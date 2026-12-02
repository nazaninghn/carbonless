from rest_framework import serializers
from .models import EmissionFactor, EmissionEntry, ReductionTarget, CustomEmissionRequest


class EmissionFactorSerializer(serializers.ModelSerializer):
    # A yearly or one-off source (capital goods, franchises …): the entry
    # form says to enter it once a year.
    is_yearly = serializers.SerializerMethodField()

    def get_is_yearly(self, obj):
        from .duplicates import is_yearly_factor
        return is_yearly_factor(obj)

    def to_representation(self, obj):
        # The entry form lists the catalogue sources. Where a source is calculated with the official factor
        # of the entry year (factor_lookup.catalogue_official), the list states that factor, so the form
        # shows the number its entry is saved with. The row and its id stay the catalogue's.
        data = super().to_representation(obj)
        official = (self.context.get('catalogue_official') or {}).get(obj.pk)
        if official is not None:
            data['factor_kg_co2e'] = str(official.factor_kg_co2e)
            data['reference'] = official.reference
            data['factor_basis'] = {'standard': official.standard, 'year': official.year}
        return data

    class Meta:
        model = EmissionFactor
        fields = '__all__'


class EmissionEntrySerializer(serializers.ModelSerializer):
    emission_factor_name = serializers.CharField(source='emission_factor.name', read_only=True)
    emission_factor_name_tr = serializers.CharField(source='emission_factor.name_tr', read_only=True)
    scope = serializers.CharField(source='emission_factor.scope', read_only=True)
    category = serializers.CharField(source='emission_factor.category', read_only=True)
    unit = serializers.CharField(source='emission_factor.unit', read_only=True)
    country = serializers.CharField(source='emission_factor.country', read_only=True)
    factor_year_used = serializers.IntegerField(source='emission_factor.year', read_only=True)
    source_dataset = serializers.CharField(source='emission_factor.source', read_only=True)
    calculated_co2e_tonne = serializers.DecimalField(
        max_digits=16, decimal_places=4, read_only=True
    )
    # Fix #58: facility_name was missing — frontend uses entry.facility_name to
    # display the facility label in the entries table and cards.  Without this
    # field, the facility badge was always hidden even when a facility was linked.
    facility_name = serializers.CharField(
        source='facility.name', read_only=True, allow_null=True, default=None
    )
    # Who entered it — shown on approval cards so an approver knows whose data it is.
    entered_by = serializers.SerializerMethodField()
    # Whether the requester entered it: a data-entry member may only change
    # their own entries, so the UI shows edit/delete only on those.
    is_mine = serializers.SerializerMethodField()
    # Whether the recorded proof file is actually in storage (a server disk
    # wiped by a redeploy leaves the record but loses the file).
    proof_available = serializers.SerializerMethodField()
    # An electricity grid factor of another country than the entry's facility
    # (a site in Germany on the Turkish grid): shown next to the entry so an
    # approver or auditor sees it. The calculation is not touched.
    facility_country = serializers.SerializerMethodField()
    factor_country_mismatch = serializers.SerializerMethodField()
    # For entries the questionnaire created: which inventory and question they
    # come from, so the UI can send the user there to correct them.
    questionnaire_source = serializers.SerializerMethodField()
    inventory_id = serializers.IntegerField(read_only=True)
    # How a questionnaire entry was calculated, {"tr", "en"}; the question's
    # number ("68" -> "Soru 68"); and, for a change waiting for review, the
    # approved value it would replace.
    # Shown with names, not catalog codes ("KV-01", "(turkey-grid-
    # distribution)"); the stored text keeps them (questionnaire.step_entries
    # .readable_text).
    calc_detail = serializers.SerializerMethodField()
    question_number = serializers.SerializerMethodField()
    replaces = serializers.SerializerMethodField()
    removed_by_change = serializers.SerializerMethodField()
    change_question = serializers.SerializerMethodField()

    def get_calc_detail(self, obj):
        from questionnaire.step_entries import readable_calc_detail
        return readable_calc_detail(obj.calc_detail)

    def get_question_number(self, obj):
        from questionnaire.step_entries import entry_group
        from questionnaire.carboniq_validation import _load_schema
        group = entry_group(obj.description)
        if not group:
            return None
        number = (_load_schema().get(group) or {}).get('number')
        return str(number) if number not in (None, '') else None

    def get_change_question(self, obj):
        """The inventory question whose save left this row waiting ("Soru 54a")."""
        if not obj.change_batch:
            return None
        from questionnaire.step_entries import question_label
        request = self.context.get('request')
        lang = 'en' if request is not None and request.query_params.get('lang') == 'en' else 'tr'
        return question_label(obj.change_batch.split(':')[0], lang)

    def get_replaces(self, obj):
        if obj.status != 'submitted':
            return None
        if obj.replaces_entry_id:
            # A form entry's change: the approved entry it would replace.
            old = obj.replaces_entry
            return {
                'co2e_kg': float(old.calculated_co2e_kg), 'quantity': float(old.quantity),
                'unit': old.emission_factor.unit, 'count': 1, 'proof_carried': False,
                'month': old.month, 'year': old.year,
                'facility': old.facility_id, 'facility_name': old.facility.name if old.facility_id else None,
            }
        from questionnaire.step_entries import entry_group, _step_entries
        group = entry_group(obj.description)
        if not group:
            return None
        cache = self.context.setdefault('_replaces', {})
        key = (obj.company_id, obj.year, group, obj.inventory_id)
        if key not in cache:
            cache[key] = [e for e in _step_entries(obj.company_id, obj.year, group, obj.inventory).select_related('emission_factor')
                          if e.status == 'approved']
        approved = cache[key]
        # The approved row of the same facility / site (an answer asked per
        # facility has one row each — its text may differ: a single facility
        # left drops the " · name" suffix); else everything the answer had.
        old = ([e for e in approved
                if e.facility_id == obj.facility_id and e.description == obj.description]
               or ([e for e in approved if e.facility_id == obj.facility_id] if obj.facility_id else []))
        if not old and not (obj.facility_id and any(e.facility_id for e in approved)):
            old = approved   # a new facility's row replaces nothing (see removed_by_change)
        if not old:
            return None
        same = len(old) == 1
        proof = obj.proof_document.name if obj.proof_document else ''
        return {
            'co2e_kg': float(sum(e.calculated_co2e_kg for e in old)),
            'quantity': float(old[0].quantity) if same else None,
            'unit': old[0].emission_factor.unit if same else None,
            'count': len(old),
            # The proof came with the approved row it replaces, attached to
            # that (different) value.
            'proof_carried': bool(proof) and any(
                e.proof_document and e.proof_document.name == proof and e.quantity != obj.quantity for e in old),
        }


    def get_removed_by_change(self, obj):
        """The approved rows of the same inventory answer that approving this
        change removes with no row taking their place (a facility whose
        electricity is no longer calculated, a source answered away) — so the
        reviewer sees them, not only the rows that change."""
        if obj.status != 'submitted' or obj.replaces_entry_id or not obj.change_batch:
            return []
        from questionnaire.step_entries import entry_group, _step_entries
        group = entry_group(obj.description)
        if not group:
            return []
        cache = self.context.setdefault('_removed', {})
        key = (obj.company_id, obj.year, group, obj.inventory_id)
        if key not in cache:
            rows = list(_step_entries(obj.company_id, obj.year, group, obj.inventory)
                        .select_related('emission_factor', 'facility'))
            approved = [e for e in rows if e.status == 'approved']
            waiting = [e for e in rows if e.status == 'submitted']
            if not waiting or any(not e.facility_id for e in waiting):
                # a row with no facility stands for the whole answer (replaces)
                cache[key] = []
            else:
                kept_facilities = {e.facility_id for e in waiting if e.facility_id}
                kept_text = {e.description for e in waiting}
                cache[key] = [{
                    'id': e.id, 'facility_name': e.facility.name if e.facility_id else None,
                    'factor_name': e.emission_factor.name, 'factor_name_tr': e.emission_factor.name_tr or '',
                    'quantity': float(e.quantity),
                    'unit': e.emission_factor.unit, 'co2e_kg': float(e.calculated_co2e_kg),
                } for e in approved
                    if e.facility_id and e.facility_id not in kept_facilities and e.description not in kept_text]
        return cache[key]

    def get_questionnaire_source(self, obj):
        desc = obj.description or ''
        if not desc.startswith('Questionnaire step '):
            return None
        step_id = desc[len('Questionnaire step '):].split(' ')[0]
        if obj.inventory_id:
            # The entry names its inventory: that is the one to open, not "the newest of that year".
            return {'report_id': obj.inventory_id, 'step_id': step_id}
        cache = self.context.setdefault('_inventory_by_year', {})
        key = (obj.company_id, obj.year)
        if key not in cache:
            from questionnaire.models import CarbonReport
            report = (CarbonReport.objects
                      .filter(company_id=obj.company_id, reporting_year=obj.year)
                      .order_by('-updated_at').only('id').first())
            cache[key] = report.id if report else None
        if not cache[key]:
            return None
        return {'report_id': cache[key], 'step_id': step_id}

    def get_facility_country(self, obj):
        return ((obj.facility.country if obj.facility_id and obj.facility else '') or '').strip().upper() or None

    def get_factor_country_mismatch(self, obj):
        from .factor_lookup import grid_matches_country
        if not obj.facility_id or not obj.facility:
            return False
        return grid_matches_country(obj.emission_factor, obj.facility.country) is False

    def get_proof_available(self, obj):
        f = obj.proof_document
        if not f:
            return False
        try:
            return f.storage.exists(f.name)
        except Exception:
            return False

    def get_is_mine(self, obj):
        request = self.context.get('request')
        return bool(request and obj.user_id and obj.user_id == request.user.id)

    def get_entered_by(self, obj):
        u = obj.user
        if not u:
            return None
        return u.get_full_name() or u.email or u.username

    class Meta:
        model = EmissionEntry
        # Fix #40: Added status, approved_at, rejected_reason so clients can see
        # whether an entry is pending/approved/rejected without a separate request.
        # These fields are read-only — the approval workflow uses approve_entry_view.
        # Fix #57: Added proof_document so the frontend paperclip icon and the
        # "Upload a proof document" getting-started step work correctly.
        fields = [
            'id', 'emission_factor', 'emission_factor_name',
            'emission_factor_name_tr', 'scope', 'category', 'unit',
            'country', 'year', 'month', 'quantity',
            'calculated_co2e_kg', 'calculated_co2e_tonne',
            'factor_year_used', 'source_dataset',
            # Audit trail: the factor value/source actually used at calculation
            # time, frozen on first save — distinct from factor_year_used /
            # source_dataset above, which read the *live* EmissionFactor row
            # and would silently show a different value if that row is ever
            # corrected or re-pointed after this entry was calculated.
            'factor_value_snapshot', 'factor_source_snapshot',
            'description', 'facility', 'facility_name',
            'proof_document',
            'status', 'approved_at', 'rejected_reason',
            'created_at', 'updated_at', 'entered_by', 'is_mine', 'proof_available', 'questionnaire_source',
            'inventory_id',
            'calc_detail', 'question_number', 'replaces', 'removed_by_change', 'replaces_entry', 'delete_requested',
            'change_batch', 'change_question', 'facility_country', 'factor_country_mismatch',
        ]
        read_only_fields = [
            'calculated_co2e_kg', 'facility_name', 'replaces_entry', 'delete_requested', 'change_batch',
            'status', 'approved_at', 'rejected_reason',
            'created_at', 'updated_at',
            'factor_value_snapshot', 'factor_source_snapshot',
        ]

    # Same limits as EmissionEntry.clean(); checked here so a bad upload is a
    # 400 with a message instead of a ValidationError escaping save() as a 500.
    PROOF_MAX_BYTES = 10 * 1024 * 1024
    PROOF_EXTENSIONS = ('.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx', '.xls', '.xlsx')

    def validate_proof_document(self, value):
        if not value:
            return value
        import os
        if value.size > self.PROOF_MAX_BYTES:
            raise serializers.ValidationError('File size must be under 10MB.')
        if os.path.splitext(value.name)[1].lower() not in self.PROOF_EXTENSIONS:
            raise serializers.ValidationError(
                'File type not allowed. Use: ' + ', '.join(self.PROOF_EXTENSIONS)
            )
        return value

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError('Quantity must be greater than zero.')
        # Sanity ceiling, not a real-world limit — guards against a typo'd or
        # malicious value silently corrupting calculated_co2e_kg totals and
        # downstream ISO 14064-1 reports.
        if value > 1_000_000_000_000:
            raise serializers.ValidationError('Quantity is unrealistically large — please check the value.')
        return value

    def validate_facility(self, value):
        if value is None:
            return value
        from companies.utils import get_current_company
        request = self.context.get('request')
        company = get_current_company(request.user) if request else None
        if not company or value.company_id != company.id:
            raise serializers.ValidationError('Facility not found.')
        return value

    def validate(self, attrs):
        # No entries for a month that hasn't started yet (emissions/periods.py).
        from emissions.periods import FUTURE_PERIOD_CODE, future_period_message, is_future_period
        year = attrs.get('year', getattr(self.instance, 'year', None))
        month = attrs.get('month', getattr(self.instance, 'month', None))
        if ('year' in attrs or 'month' in attrs) and is_future_period(year, month):
            raise serializers.ValidationError(
                {'month': [future_period_message('en')], 'code': FUTURE_PERIOD_CODE})
        from emissions.periods import INVALID_YEAR_CODE, invalid_year_message, is_invalid_year
        if 'year' in attrs and is_invalid_year(year):
            raise serializers.ValidationError(
                {'year': [invalid_year_message('en')], 'code': INVALID_YEAR_CODE})
        # A facility's electricity uses its own country's grid factor only —
        # not another country's grid or an average (checked when the factor
        # or the facility is set or changed; older entries keep theirs).
        factor = attrs.get('emission_factor', getattr(self.instance, 'emission_factor', None))
        facility = attrs.get('facility', getattr(self.instance, 'facility', None))
        changed = self.instance is None or (
            ('emission_factor' in attrs and attrs['emission_factor'] != self.instance.emission_factor)
            or ('facility' in attrs and attrs['facility'] != self.instance.facility))
        country = (getattr(facility, 'country', '') or '').strip()
        if changed and factor is not None and country and (factor.slug or '') in _GRID_SLUGS():
            from .factor_lookup import (FACILITY_GRID_MISSING, facility_grid_missing_message, facility_grid_slug,
                                        turkey_grid_slug)
            wanted = facility_grid_slug(country)
            if wanted == 'turkey-grid':
                # Turkey: the factor of the facility's grid connection; none
                # chosen yet -> nothing to calculate with (it waits).
                wanted = turkey_grid_slug(getattr(facility, 'grid_connection', ''))
            if factor.slug != wanted:
                if not wanted:
                    year = attrs.get('year', getattr(self.instance, 'year', None))
                    msg_en = facility_grid_missing_message(facility, 'en', year)
                    msg_tr = facility_grid_missing_message(facility, 'tr', year)
                    code = FACILITY_GRID_MISSING
                else:
                    msg_en = (f"{facility.name} is in {country.upper()}: its electricity must use that country's "
                              f"grid factor, not \"{factor.name}\".")
                    msg_tr = (f"{facility.name} tesisi {country.upper()} konumunda: elektriği o ülkenin şebeke "
                              f"faktörüyle hesaplanmalı, \"{factor.name_tr or factor.name}\" ile değil.")
                    code = 'facility_grid_mismatch'
                raise serializers.ValidationError(
                    {'emission_factor': [msg_en], 'code': code, 'message_en': msg_en, 'message_tr': msg_tr})
        return attrs


def _GRID_SLUGS():
    from .factor_lookup import GRID_BY_COUNTRY
    from .factor_lookup import TURKEY_GRID_SLUGS
    return {*TURKEY_GRID_SLUGS, 'eu-grid', 'grid-average', *GRID_BY_COUNTRY.values()}


class ReductionTargetSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReductionTarget
        fields = '__all__'
        # 'company' is set server-side from the requester's own membership
        # (see ReductionTargetViewSet.perform_create) — must stay read-only
        # or a PATCH could reassign a target to an unrelated company.
        # 'inventory' (multi-inventory link) likewise: with '__all__' it would
        # accept any inventory id, another company's included. Reduction targets are
        # deliberately company-wide (see ReductionTargetViewSet), so it stays unset.
        read_only_fields = ['user', 'company', 'created_at', 'inventory']


class CustomEmissionRequestSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)

    class Meta:
        model = CustomEmissionRequest
        fields = [
            'id', 'username', 'scope', 'category_name', 'source_name',
            'description', 'unit', 'quantity', 'year', 'month', 'facility',
            'status', 'admin_notes', 'approved_factor_kg_co2e',
            'calculated_co2e_kg', 'linked_entry', 'electricity_method',
            'inventory', 'proposed_factor_kg_co2e', 'factor_source_type', 'factor_source', 'factor_document',
            'has_document', 'auto_accepted',
            'created_at', 'updated_at'
        ]
        read_only_fields = [
            'user', 'status', 'admin_notes', 'approved_factor_kg_co2e',
            'calculated_co2e_kg', 'linked_entry', 'electricity_method', 'auto_accepted', 'created_at', 'updated_at'
        ]
        extra_kwargs = {'factor_document': {'write_only': True, 'required': False}}

    has_document = serializers.SerializerMethodField()

    def get_has_document(self, obj):
        return bool(obj.factor_document)

    # ── the organisation's own factor ────────────────────────────────────────
    FACTOR_MAX = 1_000_000
    SOURCE_MIN, SOURCE_MAX = 10, 500

    def validate_inventory(self, value):
        if value is None:
            return value
        from companies.utils import get_current_company
        request = self.context.get('request')
        company = get_current_company(request.user) if request else None
        if not company or value.company_id != company.id:
            raise serializers.ValidationError('Envanter bulunamadı / Inventory not found.')
        if value.signed_at is not None:
            raise serializers.ValidationError('İmzalanmış bir envantere kayıt eklenemez / Nothing can be added to a signed inventory.')
        return value

    def validate_proposed_factor_kg_co2e(self, value):
        if value is None:
            return value
        if value <= 0:
            raise serializers.ValidationError('Emisyon faktörü sıfırdan büyük olmalıdır / The emission factor must be greater than zero.')
        if value > self.FACTOR_MAX:
            raise serializers.ValidationError('Emisyon faktörü gerçekçi değil; değeri ve birimi kontrol edin / '
                                              'The emission factor is unrealistically large; check the value and its unit.')
        return value

    def validate_factor_document(self, value):
        if not value:
            return value
        import os
        if value.size > CustomEmissionRequest.DOCUMENT_MAX_BYTES:
            raise serializers.ValidationError("Dosya 10 MB'tan küçük olmalıdır / The file must be under 10 MB.")
        if os.path.splitext(value.name)[1].lower() not in CustomEmissionRequest.DOCUMENT_EXTENSIONS:
            allowed = ', '.join(CustomEmissionRequest.DOCUMENT_EXTENSIONS)
            raise serializers.ValidationError(f'Bu dosya türü kabul edilmiyor ({allowed}) / This file type is not accepted ({allowed}).')
        return value

    def _own_factor(self, attrs):
        """The cross-field rules of the organisation's own factor (called from validate)."""
        factor = attrs.get('proposed_factor_kg_co2e')
        if factor is None:
            # No own factor: the request is the earlier kind (the advisor assigns the factor).
            for k in ('factor_source_type', 'factor_source', 'factor_document'):
                attrs.pop(k, None)
            return attrs
        kind = attrs.get('factor_source_type') or ''
        where = (attrs.get('factor_source') or '').strip()
        if not kind:
            raise serializers.ValidationError({'factor_source_type': [
                'Faktörün nereden geldiğini seçin / Choose where the factor comes from.']})
        if not (self.SOURCE_MIN <= len(where) <= self.SOURCE_MAX):
            raise serializers.ValidationError({'factor_source': [
                f'Faktörün kaynağını yazın ({self.SOURCE_MIN}–{self.SOURCE_MAX} karakter: yayın, tablo, yıl veya belge adı) / '
                f'Write where the factor comes from ({self.SOURCE_MIN}–{self.SOURCE_MAX} characters: publication, table, year or document).']})
        attrs['factor_source'] = where
        if kind != CustomEmissionRequest.FACTOR_SOURCE_PUBLISHED and not attrs.get('factor_document'):
            raise serializers.ValidationError({'factor_document': [
                'Yayımlanmış bir kaynak dışındaki faktörler için belge yükleyin; danışman inceler / '
                'Upload the document for a factor that is not from a published source; an advisor reviews it.']})
        return attrs

    def update(self, instance, validated_data):
        # The inventory a request belongs to is fixed when it is created (the questionnaire it was entered from);
        # a later edit never moves it to another inventory.
        validated_data.pop('inventory', None)
        return super().update(instance, validated_data)

    def create(self, validated_data):
        factor = validated_data.get('proposed_factor_kg_co2e')
        if factor is not None and validated_data.get('factor_source_type') == CustomEmissionRequest.FACTOR_SOURCE_PUBLISHED:
            # A factor from a published source the organisation names is accepted as submitted: it counts at once,
            # stays listed for the advisor, and can still be rejected later.
            validated_data.update(
                status='approved', auto_accepted=True, approved_factor_kg_co2e=factor,
                calculated_co2e_kg=validated_data['quantity'] * factor,
                admin_notes='Accepted when submitted: the organisation states a published source for its own factor. / '
                            'Gönderildiğinde kabul edildi: kuruluş kendi faktörü için yayımlanmış bir kaynak belirtti.')
        return super().create(validated_data)

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError('Quantity must be greater than zero.')
        if value > 1_000_000_000_000:
            raise serializers.ValidationError('Quantity is unrealistically large — please check the value.')
        return value

    def validate_unit(self, value):
        # A unit, not a sentence (the form offers a list plus a short "other").
        value = (value or '').strip()
        if len(value) > 20:
            raise serializers.ValidationError('Enter a short unit (at most 20 characters), e.g. litre, kg, kWh.')
        return value

    def validate_facility(self, value):
        if value is None:
            return value
        from companies.utils import get_current_company
        request = self.context.get('request')
        company = get_current_company(request.user) if request else None
        if not company or value.company_id != company.id:
            raise serializers.ValidationError('Facility not found.')
        return value

    def validate(self, attrs):
        from emissions.periods import FUTURE_PERIOD_CODE, future_period_message, is_future_period
        if is_future_period(attrs.get('year'), attrs.get('month')):
            raise serializers.ValidationError(
                {'month': [future_period_message('en')], 'code': FUTURE_PERIOD_CODE})
        from emissions.periods import INVALID_YEAR_CODE, invalid_year_message, is_invalid_year
        if is_invalid_year(attrs.get('year')):
            raise serializers.ValidationError(
                {'year': [invalid_year_message('en')], 'code': INVALID_YEAR_CODE})
        return self._own_factor(attrs)
