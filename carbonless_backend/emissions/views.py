from rest_framework import viewsets, status
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from django.db.models import Sum
from django.http import HttpResponse
from django.utils import timezone
from datetime import datetime, timezone as dt_timezone
from .models import EmissionFactor, EmissionEntry, ReductionTarget, CustomEmissionRequest
from .serializers import (
    EmissionFactorSerializer, EmissionEntrySerializer,
    ReductionTargetSerializer, CustomEmissionRequestSerializer
)
from .calculator import calculate_emissions, get_available_countries
from .inventory import is_annual
from .periods import year_from_query
try:
    from .scope3_categories import SCOPE3_CATEGORIES, SCOPE3_GHG_NUMBER
except ImportError:
    SCOPE3_CATEGORIES = {}
    SCOPE3_GHG_NUMBER = {}
from companies.utils import get_current_company
from companies.permissions import NotAuditorForWrites, ApproverForWrites


def _inventory_scope(request, company, year, param='inventory_id'):
    """(inventory or None, year, error Response or None) for `?inventory_id=` / `?year=`.

    An inventory named by id is checked against the caller's company (400, same answer for "missing" and
    "someone else's"); no id and several inventories for the year is a 409, never a mix of them. See
    emissions/inventory_scope.py."""
    from .inventory_link import InventorySelectionError
    from .inventory_scope import InventoryRequired, resolve_scope
    try:
        inventory, year = resolve_scope(company, year, request.query_params.get(param))
    except InventorySelectionError as exc:
        return None, year, Response(exc.payload(), status=400)
    except InventoryRequired as exc:
        return None, year, Response(exc.payload(), status=409)
    return inventory, year, None


class EmissionFactorViewSet(viewsets.ReadOnlyModelViewSet):
    """List and retrieve emission factors — returns only active defaults"""
    queryset = EmissionFactor.objects.filter(is_active=True, is_default=True)
    serializer_class = EmissionFactorSerializer
    permission_classes = [AllowAny]
    pagination_class = None  # Return all factors at once (small dataset)

    def _inventory(self):
        """The inventory whose factors are asked for, when the requester may read it, else None:
        `?inventory_id=` names it; `?entry_year=` asks for the inventory that would hold an entry of that
        year made in the dashboard form (the only inventory of the year — emissions/entry_standard.py)."""
        params = self.request.query_params
        user = getattr(self.request, 'user', None)
        if user is None or not user.is_authenticated:
            return None
        company = get_current_company(user)
        if params.get('inventory_id') not in (None, ''):
            from .inventory_link import InventorySelectionError, resolve_inventory
            try:
                return resolve_inventory(company, params.get('inventory_id'))
            except InventorySelectionError:
                return None
        if params.get('entry_year') not in (None, ''):
            from .entry_standard import holding_inventory
            return holding_inventory(company, params.get('entry_year'))
        return None

    def _catalogue_year(self):
        """The entry year when the list is read for an entry calculated on the platform catalogue (no
        inventory holds it, or the one that does has no factor standard), else None."""
        params = self.request.query_params
        inventory = self._inventory()
        if inventory is not None:
            from .entry_standard import inventory_standard_of
            return None if inventory_standard_of(inventory) else inventory.reporting_year
        try:
            return int(params.get('entry_year')) if params.get('entry_year') not in (None, '') else None
        except (TypeError, ValueError):
            return None

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        context = self.get_serializer_context()
        year = self._catalogue_year()
        if year:
            from .factor_lookup import catalogue_official_many
            context['catalogue_official'] = catalogue_official_many(list(queryset), year)
        return Response(self.get_serializer_class()(queryset, many=True, context=context).data)

    def get_queryset(self):
        qs = super().get_queryset()
        inventory = self._inventory()
        if inventory is not None:
            # The sources as THIS inventory calculates them: each on the row of its factor standard and
            # year, so the form shows and saves the numbers the questionnaire uses.
            from .entry_standard import factors_for_inventory
            qs = EmissionFactor.objects.filter(pk__in=[f.pk for f in factors_for_inventory(inventory)])
        scope = self.request.query_params.get('scope')
        category = self.request.query_params.get('category')
        country = self.request.query_params.get('country')
        source = self.request.query_params.get('source')
        if scope:
            qs = qs.filter(scope=scope)
        if category:
            qs = qs.filter(category=category)
        if country:
            qs = qs.filter(country=country)
        if source:
            qs = qs.filter(source=source)
        return qs


def _summary_standard(inventory):
    from .entry_standard import inventory_standard_of
    return inventory_standard_of(inventory) if inventory is not None else ''


def _summary_off_standard(inventory):
    from .entry_standard import off_standard_notes
    return off_standard_notes(inventory) if inventory is not None else []


APPROVER_ROLES = ('owner', 'admin', 'manager')
# Fields whose change alters an entry's emissions; changing them on an
# approved entry sends it back for approval when a data-entry member does it.
_AMOUNT_FIELDS = ('quantity', 'emission_factor', 'year', 'month', 'facility')


def _drop_waiting_changes(entries):
    """Changes still waiting on `entries` (submitted or rejected copies made
    by a data-entry member's edit): dropped when the entry itself goes or is
    asked to go, so a change never outlives what it was changing."""
    ids = [e.pk for e in entries if e.pk]
    if ids:
        EmissionEntry.objects.filter(replaces_entry_id__in=ids).exclude(status='approved').delete()


def _log_entry(request, action, entry, detail, **extra):
    """Audit-trail row for an emission entry, tagged with its company so the
    company's change history (Settings → History) can list it."""
    from accounts.models import ActivityLog
    ActivityLog.objects.create(
        user=request.user, action=action, detail=detail,
        ip_address=request.META.get('REMOTE_ADDR'),
        target_type='EmissionEntry', target_id=str(entry.id),
        metadata={'company_id': entry.company_id, **extra},
    )


def _log_answer_review(request, action, entry, step, entries, **extra):
    """History row for an inventory answer's rows approved or rejected together."""
    from .audit import answer_text, log_company_activity
    log_company_activity(
        request.user, entry.company_id, action,
        answer_text(entry.year, step, entries, 'tr'), answer_text(entry.year, step, entries, 'en'),
        target_type='EmissionEntry', target_id=entry.id, request=request,
        status_before='submitted', status_after='approved' if action == 'entry_approved' else 'draft', **extra)


def _entry_summary(entry):
    return (f'{entry.emission_factor.name} · {entry.year}/{entry.month:02d} · '
            f'{format(entry.quantity.normalize(), "f") if hasattr(entry.quantity, "normalize") else entry.quantity} '
            f'{entry.emission_factor.unit}')


class EmissionEntryViewSet(viewsets.ModelViewSet):
    """CRUD for emission entries — fully company-scoped via membership"""
    serializer_class = EmissionEntrySerializer
    permission_classes = [IsAuthenticated, NotAuditorForWrites]

    def get_queryset(self):
        from emissions.utils import scope_queryset_to_company
        qs = scope_queryset_to_company(
            EmissionEntry.objects.select_related('emission_factor', 'company', 'facility', 'user'),
            self.request.user
        )
        year = year_from_query(self.request, 'year')
        scope = self.request.query_params.get('scope')
        inventory_id = self.request.query_params.get('inventory_id')
        if inventory_id is not None:
            from .inventory_link import resolve_inventory, InventorySelectionError
            company = get_current_company(self.request.user)
            try:
                inventory = resolve_inventory(company, inventory_id)
                if inventory is not None:
                    # The same rows the summary reads for this inventory (its own, plus the year's
                    # unassigned ones when it is the year's only inventory): list and totals agree.
                    from .inventory_scope import scope_q
                    qs = qs.filter(scope_q(inventory))
            except InventorySelectionError:
                return EmissionEntry.objects.none()
        elif self.request.query_params.get('unassigned') in ('1', 'true'):
            # Records that belong to no inventory (read-only information; never part of an inventory total).
            qs = qs.filter(inventory__isnull=True)
        if year:
            qs = qs.filter(year=year)
        if scope:
            qs = qs.filter(emission_factor__scope=scope)
        return qs

    @staticmethod
    def _standard_factor(chosen, company, year, inventory):
        """The row of the chosen source that the inventory holding the entry calculates with (its factor
        standard and year) — the same row the questionnaire and the chat use; refused, in both languages,
        when that standard publishes none (emissions/entry_standard.py)."""
        from rest_framework.exceptions import ValidationError
        from .entry_standard import factor_for_entry, split_message
        factor, error = factor_for_entry(chosen, company, year, inventory)
        if error:
            raise ValidationError({
                'emission_factor': [split_message(error, 'en')], 'code': 'factor_standard',
                'message_en': split_message(error, 'en'), 'message_tr': split_message(error, 'tr')})
        return factor

    def _restated_factor(self, instance, vd):
        """For an edit that changes the source or the year: the row to store, else None."""
        changed = any(f in vd and vd[f] != getattr(instance, f) for f in ('emission_factor', 'year'))
        if not changed:
            return None
        return self._standard_factor(vd.get('emission_factor', instance.emission_factor), instance.company,
                                     vd.get('year', instance.year), instance.inventory)

    def perform_create(self, serializer):
        company = get_current_company(self.request.user)
        if not company:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': 'No company found. Please create or join a company first.'})
        from .duplicates import find_duplicate, is_confirmed, PossibleDuplicate, find_annual_overlap, AnnualOverlap
        # The inventory the client named (checked: same company, same year, not signed/completed) is
        # resolved first: the duplicate checks below compare with ITS records only.
        from .inventory_link import inventory_for_request
        inventory = inventory_for_request(self.request, company, year=serializer.validated_data.get('year'),
                                          forbid_locked=True)
        # One factor for one source wherever it is entered: the chosen source is stored on the row of the
        # inventory's factor standard and year (before the duplicate checks, which compare by factor).
        serializer.validated_data['emission_factor'] = self._standard_factor(
            serializer.validated_data.get('emission_factor'), company, serializer.validated_data.get('year'), inventory)
        if not is_confirmed(self.request.data):
            v = serializer.validated_data
            existing = find_duplicate(company, v.get('emission_factor'), v.get('year'), v.get('month'), v.get('quantity'),
                                      inventory=inventory)
            if existing:
                raise PossibleDuplicate(existing)
            overlap = find_annual_overlap(company, v.get('emission_factor'), v.get('year'), v.get('facility'),
                                          inventory=inventory)
            if overlap:
                raise AnnualOverlap(overlap)
            from .duplicates import find_yearly_repeat, YearlyRepeat
            repeat = find_yearly_repeat(company, v.get('emission_factor'), v.get('year'), v.get('month'), v.get('facility'),
                                        inventory=inventory)
            if repeat:
                raise YearlyRepeat(repeat)
        # Same rule as chat/questionnaire saves (create_entry_from_activity):
        # owners, admins and managers are approvers, so their own entries don't
        # wait in the review queue; data-entry members' entries do.
        from .factor_lookup import _get_entry_status
        # Multi-inventory stage 1: tagged only with an inventory the client named and the server
        # checked (same company, same year, not signed/completed); otherwise it stays company-level.
        # Protective only (assigns nothing): a record that names no inventory is refused when the company
        # has a signed inventory for its year; a named inventory must not be signed.
        from questionnaire.immutability import assert_period_writable
        assert_period_writable(company, serializer.validated_data.get('year'), inventory)
        serializer.save(
            user=self.request.user, company=company,
            status=_get_entry_status(self.request.user, company),
            inventory=inventory,
        )
        from .notifications import notify_entry_submitted
        notify_entry_submitted(serializer.instance)
        _log_entry(self.request, 'entry_created', serializer.instance, _entry_summary(serializer.instance))

    def _check_can_change(self, instance):
        """A data-entry member changes or deletes only their own entries;
        owner/admin/manager may change any entry of the company."""
        from rest_framework.exceptions import PermissionDenied
        from companies.permissions import current_role
        if instance.user_id != self.request.user.id and current_role(self.request.user) not in APPROVER_ROLES:
            raise PermissionDenied('Only the person who entered this record, or an owner, admin or manager, can change it.')

    def update(self, request, *args, **kwargs):
        # A questionnaire-created entry is rebuilt from its questionnaire answer
        # whenever that question is saved again, so an amount changed here
        # would silently come back. It is corrected in the questionnaire.
        instance = self.get_object()
        self._check_can_change(instance)
        # An entry that is not assigned to an inventory, or whose inventory is signed or completed, takes no
        # change at all (field edit, proof, pending-change copy): refused before anything is written.
        from questionnaire.immutability import assert_entry_mutable
        assert_entry_mutable(instance)
        if ((instance.description or '').startswith('Questionnaire step ')
                and any(k in request.data for k in ('quantity', 'emission_factor', 'year', 'month'))):
            return Response({
                'error': 'This entry comes from the questionnaire; correct it there.',
                'code': 'edit_in_questionnaire',
            }, status=400)
        pending = self._pending_change(request, instance, partial=kwargs.get('partial', False))
        if pending is not None:
            return pending
        return super().update(request, *args, **kwargs)

    def _pending_change(self, request, instance, partial):
        """A data-entry member changing the amount of an approved entry: the
        change waits as its own entry next to the approved one, which stays in
        the totals until the change is approved (same rule as an inventory
        answer). Returns the response, or None when this is an ordinary edit."""
        from .factor_lookup import _get_entry_status
        from .notifications import notify_entry_submitted
        if instance.status != 'approved' or _get_entry_status(request.user, instance.company) != 'submitted':
            return None
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data
        if not any(f in vd and vd[f] != getattr(instance, f) for f in _AMOUNT_FIELDS):
            return None
        restated = self._restated_factor(instance, vd)
        if restated is not None:
            vd['emission_factor'] = restated
        # One waiting change per approved entry: a second edit replaces the
        # first, and a change after a deletion request takes its place.
        _drop_waiting_changes([instance])
        if instance.delete_requested:
            type(instance).objects.filter(pk=instance.pk).update(delete_requested=False)
            instance.delete_requested = False
        new = EmissionEntry(
            user=request.user, company=instance.company, status='submitted',
            replaces_entry=instance,
            # The replacement stays in the same inventory as the entry it replaces: an explicit copy of
            # that entry's own link (nothing inferred); without it the copy would be unassigned and could
            # never be approved.
            inventory_id=instance.inventory_id,
            emission_factor=vd.get('emission_factor', instance.emission_factor),
            year=vd.get('year', instance.year), month=vd.get('month', instance.month),
            quantity=vd.get('quantity', instance.quantity),
            description=vd.get('description', instance.description),
            facility=vd['facility'] if 'facility' in vd else instance.facility,
        )
        upload = vd.get('proof_document')
        new.proof_document = upload if upload else instance.proof_document
        new.save()
        notify_entry_submitted(new)
        _log_entry(request, 'entry_updated', new, f'{_entry_summary(instance)} → {_entry_summary(new)}',
                   status_before='approved', status_after='submitted')
        data = dict(self.get_serializer(new).data)
        data['pending_change'] = True
        return Response(data, status=200)

    def perform_update(self, serializer):
        from .factor_lookup import _get_entry_status
        from .notifications import notify_entry_submitted
        from questionnaire.immutability import assert_entry_mutable
        assert_entry_mutable(serializer.instance)        # defence in depth: update() refused it already
        before = serializer.instance
        old = _entry_summary(before)
        was_status = before.status
        restated = self._restated_factor(before, serializer.validated_data)
        if restated is not None:
            serializer.validated_data['emission_factor'] = restated
        amount_changed = any(
            f in serializer.validated_data and serializer.validated_data[f] != getattr(before, f)
            for f in _AMOUNT_FIELDS
        )
        # Editing a rejected entry is how its author fixes and resends it, and
        # changing the amount of an approved one is a new figure: both go back
        # through the same approval rule as a new entry (a data-entry member's
        # change waits for approval; an approver's counts at once).
        if was_status == 'draft' or (was_status == 'approved' and amount_changed):
            instance = serializer.save(
                status=_get_entry_status(self.request.user, before.company),
                rejected_reason='',
            )
            notify_entry_submitted(instance)
        else:
            instance = serializer.save()
        new = _entry_summary(instance)
        _log_entry(self.request, 'entry_updated', instance,
                   f'{old} → {new}' if old != new else new,
                   status_before=was_status, status_after=instance.status)

    def destroy(self, request, *args, **kwargs):
        # Same as an edit: an entry of an existing inventory is rebuilt from
        # its answer at the next save, so deleting it here would not last.
        instance = self.get_object()
        self._check_can_change(instance)
        # Unassigned, or signed / completed: no delete, no delete-request, nothing waiting is touched.
        from questionnaire.immutability import assert_entry_mutable
        assert_entry_mutable(instance)
        if (instance.description or '').startswith('Questionnaire step '):
            from questionnaire.models import CarbonReport
            if CarbonReport.objects.filter(company_id=instance.company_id, reporting_year=instance.year).exists():
                return Response({
                    'error': 'This entry comes from the questionnaire; change the answer there.',
                    'code': 'edit_in_questionnaire',
                }, status=400)
        # A data-entry member deleting an approved entry asks for it: the entry
        # stays (and counts) until an approver accepts the deletion.
        from .factor_lookup import _get_entry_status
        if instance.status == 'approved' and _get_entry_status(request.user, instance.company) == 'submitted':
            # The latest wish wins: a change waiting on this entry is dropped.
            _drop_waiting_changes([instance])
            if not instance.delete_requested:
                type(instance).objects.filter(pk=instance.pk).update(delete_requested=True)
                instance.delete_requested = True
                from .notifications import notify_delete_requested
                notify_delete_requested(request.user, instance)
                _log_entry(request, 'entry_delete_requested', instance, _entry_summary(instance),
                           status_before='approved', status_after='approved')
            return Response({'status': 'delete_requested'}, status=202)
        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        self._check_can_change(instance)
        from questionnaire.immutability import assert_entry_mutable
        assert_entry_mutable(instance)                   # defence in depth: destroy() refused it already
        _log_entry(self.request, 'entry_deleted', instance, _entry_summary(instance),
                   status_before=instance.status)
        _drop_waiting_changes([instance])
        instance.delete()

    @action(detail=True, methods=['post'], url_path='cancel-delete')
    def cancel_delete(self, request, pk=None):
        """The author (or an approver) withdraws a deletion request: the entry
        stays approved as it was. An inventory answer's request is withdrawn
        by answering the question again in Karbon Envanteri."""
        instance = self.get_object()
        self._check_can_change(instance)
        from questionnaire.immutability import assert_entry_mutable
        assert_entry_mutable(instance)
        # Only its author takes a request back; an approver refuses it on the
        # review page, which tells the author and keeps the reason.
        if instance.user_id != request.user.pk:
            return Response({
                'error': 'Only the person who asked can withdraw it; refuse it on the review page instead.',
                'code': 'not_requester',
            }, status=403)
        if (instance.description or '').startswith('Questionnaire step '):
            return Response({
                'error': 'This entry comes from the questionnaire; answer the question again there.',
                'code': 'edit_in_questionnaire',
            }, status=400)
        if instance.delete_requested:
            type(instance).objects.filter(pk=instance.pk).update(delete_requested=False)
            _log_entry(request, 'entry_delete_withdrawn', instance, _entry_summary(instance),
                       status_before='approved', status_after='approved')
        return Response({'status': 'kept'})


class ReductionTargetViewSet(viewsets.ModelViewSet):
    """CRUD for reduction targets — fully company-scoped. A target is the
    company's commitment, so only owner/admin/manager change it; data-entry
    members and auditors see it.

    Deliberately company-wide, NOT per inventory (several inventories can share a year): a target stores its
    own `base_emissions_kg` snapshot (taken from the inventory the user chose when setting it) and `base_year`,
    and reads no inventory data afterwards. Its `inventory` column stays unset; the progress shown against it
    comes from the dashboard's selected inventory."""
    serializer_class = ReductionTargetSerializer
    permission_classes = [IsAuthenticated, NotAuditorForWrites, ApproverForWrites]

    def get_queryset(self):
        from emissions.utils import scope_queryset_to_company
        return scope_queryset_to_company(ReductionTarget.objects.all(), self.request.user)

    def perform_create(self, serializer):
        company = get_current_company(self.request.user)
        if not company:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': 'No company found.'})
        serializer.save(user=self.request.user, company=company)
        self._log('target_created', serializer.instance)

    def perform_update(self, serializer):
        serializer.save()
        self._log('target_updated', serializer.instance)

    def perform_destroy(self, instance):
        self._log('target_deleted', instance)
        instance.delete()

    def _log(self, action, target):
        from .audit import log_company_activity
        base_t = float(target.base_emissions_kg) / 1000
        pct = float(target.target_reduction_percent)

        def tr_num(v):
            return f'{v:,.1f}'.replace(',', '\x00').replace('.', ',').replace('\x00', '.')
        log_company_activity(
            self.request.user, target.company_id, action,
            f'{target.title} · baz {target.base_year}: {tr_num(base_t)} tCO₂e · {target.target_year} yılına kadar %{tr_num(pct)} azaltım',
            f'{target.title} · base {target.base_year}: {base_t:,.1f} tCO₂e · {pct:,.1f}% reduction by {target.target_year}',
            target_type='ReductionTarget', target_id=target.pk, request=self.request)


class CustomEmissionRequestViewSet(viewsets.ModelViewSet):
    """User submits custom emission requests — fully company-scoped.

    With `proposed_factor_kg_co2e` it carries the organisation's OWN emission factor for a source the list does
    not hold (multipart when a document is attached): accepted at once when the stated source is a published
    one, sent to the advisor with its document otherwise. Either way the questionnaire goes on."""
    serializer_class = CustomEmissionRequestSerializer
    permission_classes = [IsAuthenticated, NotAuditorForWrites]
    from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        from emissions.utils import scope_queryset_to_company
        return scope_queryset_to_company(CustomEmissionRequest.objects.all(), self.request.user)

    def perform_create(self, serializer):
        company = get_current_company(self.request.user)
        if not company:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': 'No company found.'})
        serializer.save(user=self.request.user, company=company)

    def _check_can_change(self, obj):
        """A request is changed or withdrawn only while it waits for review,
        and only by the member who sent it or an owner/admin/manager."""
        from rest_framework.exceptions import PermissionDenied, ValidationError
        from companies.permissions import current_role
        if obj.status != 'pending':
            raise ValidationError({'error': 'This request has already been reviewed.', 'code': 'already_reviewed'})
        if obj.user_id != self.request.user.id and current_role(self.request.user) not in ('owner', 'admin', 'manager'):
            raise PermissionDenied()

    def perform_update(self, serializer):
        self._check_can_change(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._check_can_change(instance)
        instance.delete()


# Sign-up asks 1-10 / 11-50 / … / 1000+; the questionnaire (B3) and the
# benchmark use 1-50 / 51-250 / 251-1000 / 1001-5000 / 5000+.
_BENCHMARK_BANDS = {
    '1-10': '1-50', '11-50': '1-50', '1-50': '1-50', '51-250': '51-250',
    '251-1000': '251-1000', '1000+': '1001-5000', '1001-5000': '1001-5000', '5000+': '5000+',
}


def benchmark_employee_band(value):
    """The benchmark's employee band for a sign-up or B3 answer; '' when
    unknown (shown as "not declared", never guessed)."""
    return _BENCHMARK_BANDS.get(str(value or '').strip().replace('_', '-').replace('5000-plus', '5000+'), '')


def _avoided_credit_payload(entries):
    """The recycling credit in these approved entries with its note in both
    languages, or None (see inventory.avoided_credit)."""
    from .inventory import avoided_credit, avoided_credit_note
    info = avoided_credit(entries)
    if not info:
        return None
    return {**info, 'note': {'tr': avoided_credit_note(info, True), 'en': avoided_credit_note(info, False)}}


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def emission_summary(request):
    """Get emission summary for a given year, enriched with questionnaire profile"""
    # Fix #63: was hardcoded to 2026 — use current year as the dynamic default.
    # Use UTC year to match the chat pipeline (chat/views.py, chat/local_parser.py
    # all use datetime.now(timezone.utc).year), so a dateless chat entry lands in
    # the same year the dashboard shows by default.
    year = request.query_params.get('year', datetime.now(dt_timezone.utc).year)
    company = get_current_company(request.user)

    # Multi-inventory: the summary is one inventory's (?inventory_id=), or the year's only inventory.
    inventory, year, err = _inventory_scope(request, company, year)
    if err is not None:
        return err

    # Only approved entries are part of the inventory (see emissions/inventory.py):
    # pending ('submitted') and rejected ('draft') ones stay listed on the
    # emissions page and are reported below under `not_counted`, for information.
    if inventory is not None:
        from .inventory_scope import entries_of
        entries = entries_of(inventory).filter(status='approved')
    else:
        entries = (EmissionEntry.objects.filter(company=company, year=year).filter(status='approved')
                   if company else EmissionEntry.objects.none())

    total = float(entries.aggregate(total=Sum('calculated_co2e_kg'))['total'] or 0)
    scope1 = float(entries.filter(emission_factor__scope='scope1').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0)
    scope2 = float(entries.filter(emission_factor__scope='scope2').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0)
    scope3 = float(entries.filter(emission_factor__scope='scope3').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0)

    # Questionnaire entries hold annual amounts: they are not put in a month
    # (see inventory.monthly_split) but returned as `annual_kg`.
    from .inventory import monthly_split, previous_year_change
    monthly_kg, annual_kg = monthly_split(entries)
    monthly = [{'month': m, 'total_kg': kg} for m, kg in enumerate(monthly_kg, start=1)]

    categories = entries.values('emission_factor__category').annotate(
        total_kg=Sum('calculated_co2e_kg')
    ).order_by('-total_kg')

    # Get questionnaire profile if available
    from questionnaire.models import QuestionnaireSession, CarbonReport
    from questionnaire.views import extract_profile
    questionnaire_profile = None
    session = QuestionnaireSession.objects.filter(
        user=request.user, is_complete=True
    ).first()
    if session:
        questionnaire_profile = extract_profile(session)

    # Also check CarbonReport completion (newer 137-question flow). The legacy
    # extract_profile() above returns period_type/base_year/report_language
    # fields that CarbonReport has no equivalent for — rather than force-map
    # mismatched fields, this fallback exposes CarbonReport's own fields
    # directly so ReportingTab can render real data instead of '-' placeholders.
    if not questionnaire_profile and company:
        # The inventory asked for, when it is completed. Without one: the inventory of the year asked for;
        # another year's only when that year has none (the newest one).
        completed = CarbonReport.objects.filter(company=company, status=CarbonReport.Status.COMPLETED)
        # '-id' breaks a tie between inventories saved in the same instant, so the pick is stable.
        if inventory is not None:
            completed_report = completed.filter(pk=inventory.pk).first()
        else:
            completed_report = (completed.filter(reporting_year=year).order_by('-updated_at', '-id').first()
                                or completed.order_by('-updated_at', '-id').first())
        if completed_report:
            from questionnaire.models import ReportStep
            steps = dict(ReportStep.objects.filter(report=completed_report, step_id__in=('B1', 'B3'))
                         .values_list('step_id', 'answer'))
            b1 = steps.get('B1') if isinstance(steps.get('B1'), dict) else {}
            b3 = steps.get('B3') if isinstance(steps.get('B3'), dict) else {}
            questionnaire_profile = {
                'is_complete': True,
                'report_id': completed_report.id,
                'title': completed_report.title,
                'reporting_year': completed_report.reporting_year,
                'ef_database': completed_report.ef_database,
                'boundary_approach': completed_report.boundary_approach,
                'scope3_approach': completed_report.scope3_approach,
                # Sector and size for the benchmark: the inventory's answers,
                # else what the company gave at sign-up.
                'nace_code': str(b1.get('nace_code') or company.nace_code or '').replace('NACE_', ''),
                'employee_band': benchmark_employee_band(b3.get('employee_band') or company.number_of_employees),
            }

    # This year's inventory still being filled: its answers are already in
    # the totals, so the dashboard says they are not final yet.
    inventory_in_progress = None
    if company:
        from questionnaire.views import _progress
        if inventory is not None:
            # The banner is about THIS inventory: open if it is not completed.
            open_report = inventory if inventory.status != CarbonReport.Status.COMPLETED else None
        else:
            open_report = (CarbonReport.objects.filter(company=company, reporting_year=year)
                           .exclude(status=CarbonReport.Status.COMPLETED).order_by('-updated_at').first())
            if open_report and CarbonReport.objects.filter(
                    company=company, reporting_year=year, status=CarbonReport.Status.COMPLETED).exists():
                open_report = None
        if open_report:
            prog = _progress(open_report.steps.count(), open_report.status, open_report.client_progress)
            inventory_in_progress = {
                'report_id': open_report.id, 'title': open_report.title,
                'year': open_report.reporting_year, 'percent': prog['percent'],
            }

    # Custom emission requests (approved)
    from .inventory import counted_custom_requests
    custom_approved = counted_custom_requests(company, year, inventory)
    custom_total = float(custom_approved.aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0)
    if inventory is not None:
        from .inventory_scope import customs_of
        custom_pending = customs_of(inventory).filter(status='pending').count()
    else:
        custom_pending = CustomEmissionRequest.objects.filter(
            company=company, year=year, status='pending'
        ).count() if company else 0

    # Fix #38: Replace Python loop (loaded all custom rows into memory) with a
    # single SQL GROUP BY so the scope breakdown is computed in the database.
    custom_scope_qs = (
        custom_approved.values('scope')
        .annotate(t=Sum('calculated_co2e_kg'))
    )
    for row in custom_scope_qs:
        val = float(row['t'] or 0)
        if row['scope'] == 'scope1':
            scope1 += val
        elif row['scope'] == 'scope2':
            scope2 += val
        else:
            scope3 += val
    total += custom_total

    # Scope 3 breakdown by GHG Protocol category (all 15 categories, zeros for empty)
    scope3_entries = entries.filter(emission_factor__scope='scope3')
    scope3_agg = (
        scope3_entries
        .values('emission_factor__category')
        .annotate(total_co2e_kg=Sum('calculated_co2e_kg'))
    )
    scope3_totals_map = {
        row['emission_factor__category']: float(row['total_co2e_kg'] or 0)
        for row in scope3_agg
    }
    scope3_by_category = []
    for cat_key, ghg_num in sorted(SCOPE3_GHG_NUMBER.items(), key=lambda x: x[1]):
        cat_meta = SCOPE3_CATEGORIES[cat_key]
        scope3_by_category.append({
            'category': cat_key,
            'ghg_number': ghg_num,
            'name_en': cat_meta['name_en'],
            'name_tr': cat_meta['name_tr'],
            'total_co2e_kg': scope3_totals_map.get(cat_key, 0.0),
        })

    from .inventory import not_counted
    from .inventory_scope import entries_of, unassigned_rows
    return Response({
        'year': int(year),
        'total_kg': float(total),
        'total_tonne': float(total) / 1000,
        # The year before, for "2024'e göre −%X" on the dashboard (see
        # inventory.previous_year_change).
        'previous_year_change': previous_year_change(company, year, total, inventory=inventory),
        # Pending / rejected entries of the year: not in any total above,
        # shown to the client separately as information.
        'avoided_credit': _avoided_credit_payload(entries),
        'not_counted': (not_counted(entries_of(inventory) if inventory is not None
                                    else EmissionEntry.objects.filter(company=company, year=year))
                        if company else not_counted(EmissionEntry.objects.none())),
        # The inventory this summary is about, and records of the year that belong to no inventory (a year
        # with several inventories): reported, never silently dropped from every inventory.
        'inventory_id': inventory.pk if inventory is not None else None,
        'unassigned_records': (unassigned_rows(inventory) if inventory is not None
                               else {'entries': 0, 'total_kg': 0.0}),
        'scope1_kg': float(scope1),
        'scope2_kg': float(scope2),
        'scope3_kg': float(scope3),
        'scope1_tonne': float(scope1) / 1000,
        'scope2_tonne': float(scope2) / 1000,
        'scope3_tonne': float(scope3) / 1000,
        'monthly': monthly,
        'annual_kg': annual_kg,
        # Per facility, and what is recorded for the company as a whole.
        'by_facility': [
            {'facility_id': r['facility__id'], 'facility_name': r['facility__name'],
             'total_kg': float(r['t'] or 0)}
            for r in (entries.filter(facility__isnull=False).values('facility__id', 'facility__name')
                      .annotate(t=Sum('calculated_co2e_kg')).order_by('-t'))
        ],
        'unassigned_kg': float(entries.filter(facility__isnull=True)
                               .aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0),
        'by_category': [
            {'category': c['emission_factor__category'], 'total_kg': float(c['total_kg'])}
            for c in categories
        ],
        'scope3_by_category': scope3_by_category,
        'custom_emissions': {
            'approved_total_kg': float(custom_total),
            'pending_count': custom_pending,
        },
        'questionnaire_profile': questionnaire_profile,
        # Sector and size as the company gave them at sign-up / in Settings,
        # for pages (the benchmark) that need them before any inventory is
        # finished — they used to assume "1–50 employees, general sector".
        'company_profile': ({
            'nace_code': str(company.nace_code or '').replace('NACE_', ''),
            'employee_band': benchmark_employee_band(company.number_of_employees),
        } if company else None),
        'inventory_in_progress': inventory_in_progress,
        # The factor standard this inventory is calculated on ('' = the platform catalogue, 'unset' = mixed,
        # chosen per question) and the entries made outside the questionnaire that are not on it.
        'factor_standard': _summary_standard(inventory),
        'off_standard_notes': _summary_off_standard(inventory),
        # Lets the dashboard tell "no data for this year" apart from "no data yet".
        'years_with_data': sorted(
            set(EmissionEntry.objects.filter(company=company).values_list('year', flat=True)),
            reverse=True,
        ) if company else [],
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def calculate_view(request):
    """Quick calculation without saving — supports both factor_id and slug-based lookup"""
    factor_id = request.data.get('factor_id')
    slug = request.data.get('slug') or request.data.get('source')
    activity_data = request.data.get('activity_data')
    year = request.data.get('year')  # optional

    if activity_data is None:
        return Response({'error': 'activity_data required'}, status=400)

    # Fix #41: Unguarded float()/int() raised ValueError/TypeError on non-numeric
    # input (e.g. "abc", null) producing an unhandled 500.  Now returns 400.
    try:
        activity_data = float(activity_data)
    except (TypeError, ValueError):
        return Response({'error': 'activity_data must be a valid number'}, status=400)
    if year is not None:
        try:
            year = int(year)
        except (TypeError, ValueError):
            return Response({'error': 'year must be a valid integer'}, status=400)

    # The source the caller names: a factor row (factor_id), or the catalogue row of slug + country + category.
    if factor_id:
        try:
            chosen = EmissionFactor.objects.get(pk=int(factor_id), is_active=True)
        except (EmissionFactor.DoesNotExist, TypeError, ValueError):
            return Response({'error': f'Emission factor {factor_id} not found'}, status=404)
    elif slug:
        country = request.data.get('country', 'global')
        category = request.data.get('category')
        if not category:
            return Response({'error': 'category required for slug-based lookup'}, status=400)
        rows = EmissionFactor.objects.filter(slug=slug, country=country, category=category, is_active=True,
                                             standard='')
        chosen = rows.filter(is_default=True).order_by('-year').first() or rows.order_by('-year').first()
        if chosen is None:
            return Response({'error': f'Factor not found: {slug}/{country}/{category}'}, status=404)
    else:
        return Response({'error': 'factor_id or slug+category required'}, status=400)
    if activity_data < 0:
        return Response({'error': 'Activity data cannot be negative'}, status=400)

    # Both ways calculate with the row an entry of this source and year would be saved with: the factor standard
    # and the edition of the inventory that would hold it, the official row of a catalogue source that has one
    # (emissions/entry_standard.factor_for_entry, the rule of EmissionEntryViewSet). It used to be the row named
    # by factor_id as it is, while the slug way took the official row: two amounts for one source (audit/stage10
    # finding 13). Without a year, the current year: the year a new entry is made for.
    from .entry_standard import factor_for_entry, split_message
    calc_year = year if year is not None else timezone.now().year
    factor, error = factor_for_entry(chosen, get_current_company(request.user), calc_year)
    if error:
        return Response({'error': split_message(error, 'en'), 'code': 'factor_standard',
                         'message_en': split_message(error, 'en'), 'message_tr': split_message(error, 'tr')},
                        status=400)
    result = calculate_emissions(factor.pk, activity_data)
    if 'error' in result:
        return Response(result, status=404)
    result.update({'slug': factor.slug, 'year': calc_year, 'factor_standard': factor.standard or 'catalogue'})
    return Response(result)


@api_view(['GET'])
@permission_classes([AllowAny])
def countries_view(request):
    """List available countries with emission factors"""
    return Response(get_available_countries())


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def generate_report_view(request):
    """Generate ISO 14064-1 PDF report"""
    # Subscription gate temporarily disabled — all users can generate reports
    # TODO: Re-enable when Stripe billing is connected

    year = year_from_query(request, 'year', datetime.now().year)
    lang = request.query_params.get('lang', 'tr')
    inventory, year, err = _inventory_scope(request, get_current_company(request.user), year)
    if err is not None:
        return err

    try:
        from .report_pdf import generate_report
        pdf_bytes = generate_report(request.user, year, lang, inventory=inventory)
    except Exception as e:
        import traceback, logging
        logging.getLogger(__name__).error('PDF generation failed: %s\n%s', e, traceback.format_exc())
        return Response({'error': 'PDF generation failed. Please try again or contact support.'}, status=500)

    response = HttpResponse(pdf_bytes, content_type='application/pdf')
    response['Content-Disposition'] = f'attachment; filename="carbonless_report_{year}_{lang}.pdf"'
    return response


@api_view(['POST'])
@permission_classes([IsAuthenticated, NotAuditorForWrites])
def bulk_import_view(request):
    """Import emission entries from CSV/JSON data.
    Expects: [{"factor_id": 1, "year": 2026, "month": 1, "quantity": 100, "description": "", "facility": ""}]
    """
    data = request.data
    if not isinstance(data, list):
        return Response({'error': 'Expected a list of entries'}, status=400)

    # Fix #36: Resolve company once outside the loop.
    # The old code called get_current_company(request.user) on every iteration —
    # that's N membership DB queries for N imported rows.
    company = get_current_company(request.user)

    # Multi-inventory stage 1: rows are tagged only with an inventory named explicitly in the
    # query string (?inventory_id=) and checked; otherwise they stay company-level.
    from .inventory_link import InventorySelectionError, resolve_inventory
    try:
        inventory = resolve_inventory(company, request.query_params.get('inventory_id') or None, forbid_locked=True)
    except InventorySelectionError as exc:
        return Response(exc.payload(), status=400)

    # Protective, before the first row is written (assigns nothing): rows that name no inventory are
    # refused when the company has a signed inventory for any of the years they carry; a named inventory
    # must not be signed. The whole import is refused, never half of it.
    from questionnaire.immutability import assert_period_writable
    row_years = set()
    for item in data:
        try:
            row_years.add(int((item.get('year') if isinstance(item, dict) else None) or datetime.now().year))
        except (TypeError, ValueError):
            continue
    for row_year in sorted(row_years):
        assert_period_writable(company, row_year, inventory)

    created = 0
    errors = []
    for i, item in enumerate(data):
        try:
            from decimal import Decimal, InvalidOperation
            try:
                qty = Decimal(str(item['quantity']))
            except (InvalidOperation, TypeError, ValueError):
                raise ValueError(f"Invalid quantity: {item.get('quantity')!r}")
            if qty <= 0:
                raise ValueError('Quantity must be greater than zero.')
            if qty > Decimal('1000000000000'):
                raise ValueError('Quantity is unrealistically large — please check the value.')

            # Fix #48: facility is a ForeignKey — passing an empty string raised
            # ValueError on every row.  Use facility_id and coerce '' / None to None.
            facility_id = item.get('facility') or None
            if facility_id:
                from companies.models import Facility
                if not Facility.objects.filter(id=facility_id, company=company).exists():
                    raise ValueError('Facility not found.')

            factor = EmissionFactor.objects.get(pk=item['factor_id'], is_active=True)
            row_year = item.get('year') or datetime.now().year
            if inventory is not None and inventory.reporting_year != int(row_year):
                raise ValueError('The inventory covers a different reporting year than this row.')
            entry = EmissionEntry(
                user=request.user,
                company=company,
                inventory=inventory,
                emission_factor=factor,
                # Same hardcoded-year bug already fixed elsewhere in this file
                # (see Fix #63) — a 2026 default silently misdates every row
                # that omits "year" once the calendar moves past this year.
                year=item.get('year') or datetime.now().year,
                month=item.get('month', 1),
                quantity=qty,
                description=item.get('description', ''),
                facility_id=facility_id,
            )
            entry.save()
            created += 1
        except Exception as e:
            errors.append(f'Row {i+1}: {str(e)}')

    return Response({
        'created': created,
        'errors': errors,
        'total_rows': len(data),
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def comparison_view(request):
    """Compare emissions between two years."""
    # Fix #63: use dynamic current year instead of hardcoded 2026
    _cur = datetime.now().year
    year1 = year_from_query(request, 'year1', _cur - 1)
    year2 = year_from_query(request, 'year2', _cur)

    # Fix #37: Resolve company once — the old closure called get_current_company()
    # on every get_year_data() invocation (twice per request = 2 membership queries).
    _company = get_current_company(request.user)

    def get_year_data(y, inv=None):
        company = _company
        from .inventory_scope import entries_of
        qs = (EmissionEntry.objects.filter(company=company, year=y).filter(status='approved')
              if company else EmissionEntry.objects.none())
        if inv is not None:
            qs = entries_of(inv).filter(status='approved')
        total = qs.aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0
        s1 = qs.filter(emission_factor__scope='scope1').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0
        s2 = qs.filter(emission_factor__scope='scope2').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0
        s3 = qs.filter(emission_factor__scope='scope3').aggregate(t=Sum('calculated_co2e_kg'))['t'] or 0
        return {'year': y, 'total_kg': float(total), 'total_tonne': float(total)/1000,
                'scope1_tonne': float(s1)/1000, 'scope2_tonne': float(s2)/1000, 'scope3_tonne': float(s3)/1000}

    inv1, year1, err = _inventory_scope(request, _company, year1, 'inventory_id1')
    if err is not None:
        return err
    inv2, year2, err = _inventory_scope(request, _company, year2, 'inventory_id2')
    if err is not None:
        return err
    d1 = get_year_data(year1, inv1)
    d2 = get_year_data(year2, inv2)

    change_pct = 0
    if d1['total_kg'] > 0:
        change_pct = ((d2['total_kg'] - d1['total_kg']) / d1['total_kg']) * 100

    return Response({
        'year1': d1, 'year2': d2,
        'change_percent': round(change_pct, 2),
        'change_direction': 'increase' if change_pct > 0 else 'decrease' if change_pct < 0 else 'no_change',
    })


import csv

def _export_rows(entries, lang, custom_requests=()):
    """Header and rows for the emissions CSV/Excel export, in the UI language:
    headers, factor names, scopes, categories, months and status (a rejected
    entry is listed but marked, so a column sum can leave it out). Numbers
    stay numbers; the CSV writer formats them. `custom_requests` (the approved
    ones the dashboard counts, see inventory.counted_custom_requests) follow the
    entries, one row each, in the same columns."""
    from .descriptions import display_description
    from .notifications import _unit
    from .report_pdf import _CAT
    tr = lang == 'tr'
    status_labels = {
        'approved': 'Onaylı' if tr else 'Approved',
        'submitted': 'Beklemede' if tr else 'Pending',
        'draft': 'Reddedildi' if tr else 'Rejected',
    }
    months = (['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos',
               'Eylül', 'Ekim', 'Kasım', 'Aralık'] if tr else
              ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
               'September', 'October', 'November', 'December'])
    header = (
        ['Kaynak', 'Kapsam', 'Kategori', 'Ay', 'Miktar', 'Birim', 'Faktör (kg CO2e/birim)',
         'kg CO2e', 'tCO2e', 'Faktör kaynağı', 'Tesis', 'Açıklama', 'Durum', 'Red nedeni'] if tr else
        ['Source', 'Scope', 'Category', 'Month', 'Quantity', 'Unit', 'Factor (kg CO2e/unit)',
         'kg CO2e', 'tCO2e', 'Factor reference', 'Facility', 'Description', 'Status', 'Rejection reason']
    )
    # A change or a deletion waiting on an approved entry is marked as such,
    # so a reader summing the column doesn't count a change next to the
    # approved figure it would replace.
    from .inventory import ANNUAL_PREFIX
    from .notifications import _qty
    from questionnaire.step_entries import entry_group, readable_text
    entries = list(entries.select_related('replaces_entry__emission_factor'))
    approved_groups = {(e.year, entry_group(e.description)) for e in entries
                       if e.status == 'approved' and (e.description or '').startswith(ANNUAL_PREFIX)}

    def status_label(e):
        if e.status == 'approved' and e.delete_requested:
            return 'Onaylı · silme talebi' if tr else 'Approved · deletion requested'
        if e.status == 'submitted':
            old = e.replaces_entry if e.replaces_entry_id else None
            if old is not None:
                return (f'Değişiklik onayda (onaylı: {_qty(old, lang)})' if tr
                        else f'Change pending (approved: {_qty(old, lang)})')
            if is_annual(e) and (e.year, entry_group(e.description)) in approved_groups:
                return 'Değişiklik onayda' if tr else 'Change pending'
        return status_labels.get(e.status, e.status)

    rows = []
    for e in entries:
        ef = e.emission_factor
        scope_num = (ef.scope or '').replace('scope', '')
        rows.append([
            (ef.name_tr or ef.name) if tr else ef.name,
            (f'Kapsam {scope_num}' if tr else f'Scope {scope_num}') if scope_num else '',
            _CAT[lang].get(ef.category, ef.category),
            (('Yıllık' if tr else 'Annual') if is_annual(e)
             else months[e.month - 1] if e.month and 1 <= e.month <= 12 else e.month),
            float(e.quantity), _unit(ef.unit, lang),
            float(ef.factor_kg_co2e), float(e.calculated_co2e_kg), float(e.calculated_co2e_kg) / 1000,
            # A calculated entry's factor is its own calculation, not a catalog reference.
            (('Hesaplama: ' if tr else 'Calculated: ') + readable_text((e.calc_detail or {}).get(lang, ''), lang)
             if ef.slug.startswith('calculated-') and e.calc_detail else ef.reference or ''),
            e.facility.name if e.facility_id else '', display_description(e.description, lang, e.calc_detail),
            status_label(e),
            e.rejected_reason if e.status == 'draft' else '',
        ])
    for cr in custom_requests:
        scope_num = (cr.scope or '').replace('scope', '')
        rows.append([
            cr.source_name, (f'Kapsam {scope_num}' if tr else f'Scope {scope_num}') if scope_num else '',
            cr.category_name, months[cr.month - 1] if cr.month and 1 <= cr.month <= 12 else cr.month,
            float(cr.quantity), cr.unit,
            float(cr.approved_factor_kg_co2e or 0), float(cr.calculated_co2e_kg), float(cr.calculated_co2e_kg) / 1000,
            f'Özel Talep #{cr.pk}' if tr else f'Custom Request #{cr.pk}',
            cr.facility.name if cr.facility_id else '', cr.description,
            'Onaylı · Özel Talep' if tr else 'Approved · Custom Request',
            '',
        ])
    return header, rows


def _csv_number(value, tr):
    """A number as plain text for CSV: no float noise (70.29185550000001),
    and a decimal comma for Turkish Excel."""
    text = f'{value:.6f}'.rstrip('0').rstrip('.') if isinstance(value, float) else str(value)
    return text.replace('.', ',') if tr else text


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_csv_view(request):
    """Export emission entries as CSV"""
    year = year_from_query(request, 'year', datetime.now().year)
    company = get_current_company(request.user)
    # Fix #56: Added 'facility' to select_related \u2014 the old query only joined
    # emission_factor.  Writing e.facility in the loop (a ForeignKey) triggered
    # one extra SQL query per entry that had a facility set (classic N+1).
    # Also fixed the CSV value: use e.facility.name (or '') instead of the ORM
    # object, which printed the ugly __str__ representation.
    inventory, year, err = _inventory_scope(request, company, year)
    if err is not None:
        return err
    if inventory is not None:
        from .inventory_scope import entries_of
        entries = entries_of(inventory).select_related('emission_factor', 'facility', 'user')
    else:
        entries = (
            EmissionEntry.objects
            .filter(company=company, year=year)
            .select_related('emission_factor', 'facility', 'user')
            if company else EmissionEntry.objects.none()
        )

    # Same columns as the Excel export, in the UI language (?lang=tr). Turkish
    # Excel reads ";" as the column separator and "," as the decimal mark, so
    # a comma-separated file with "1250.5" opened as one column or as dates.
    lang = 'tr' if request.query_params.get('lang') == 'tr' else 'en'
    tr = lang == 'tr'
    from .inventory import counted_custom_requests
    header, rows = _export_rows(entries.order_by('month', 'id'), lang,
                                counted_custom_requests(company, year, inventory).select_related('facility').order_by('month', 'id'))

    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = (f'attachment; filename="emisyonlar_{year}.csv"' if tr
                                       else f'attachment; filename="emissions_{year}.csv"')
    response.write('\ufeff')  # BOM so Excel reads UTF-8 (ş, ğ, ı)

    writer = csv.writer(response, delimiter=';' if tr else ',')
    writer.writerow(header)
    for row in rows:
        writer.writerow([_csv_number(v, tr) if isinstance(v, (int, float)) and not isinstance(v, bool) else v
                         for v in row])
    return response


@api_view(['GET'])
@permission_classes([AllowAny])
def api_docs_view(request):
    """Simple API documentation endpoint"""
    return Response({
        'name': 'Carbonless API',
        'version': '1.0',
        'description': 'ISO 14064-1 Carbon Inventory Platform API',
        'endpoints': {
            'auth': {
                'POST /api/accounts/register/': 'Register new user',
                'POST /api/accounts/login/': 'Login (JWT)',
                'POST /api/accounts/token/refresh/': 'Refresh token',
                'GET /api/accounts/profile/': 'Get user profile + role',
                'POST /api/accounts/change-password/': 'Change password',
                'GET /api/accounts/notifications/': 'List notifications',
            },
            'emissions': {
                'GET /api/emissions/factors/': 'List emission factors (filterable)',
                'GET /api/emissions/entries/': 'List emission entries',
                'POST /api/emissions/entries/': 'Create emission entry',
                'PATCH /api/emissions/entries/{id}/': 'Update entry',
                'DELETE /api/emissions/entries/{id}/': 'Delete entry',
                'GET /api/emissions/summary/': 'Emission summary by year',
                'POST /api/emissions/calculate/': 'Calculate emissions (by ID or slug)',
                'GET /api/emissions/report/': 'Generate PDF report',
                'GET /api/emissions/export-csv/': 'Export CSV',
                'POST /api/emissions/bulk-import/': 'Bulk import entries',
                'GET /api/emissions/comparison/': 'Year-over-year comparison',
                'GET /api/emissions/custom-requests/': 'List custom requests',
                'POST /api/emissions/custom-requests/': 'Submit custom request',
            },
            'questionnaire': {
                'POST /api/questionnaire/start/': 'Start/resume questionnaire',
                'POST /api/questionnaire/answer/': 'Submit answer',
                'GET /api/questionnaire/profile/': 'Get questionnaire profile',
                'POST /api/questionnaire/reset/': 'Reset questionnaire',
            },
            'companies': {
                'POST /api/companies/create/': 'Create company',
                'GET /api/companies/detail/': 'Get/update company',
                'GET /api/companies/facilities/': 'List facilities',
                'POST /api/companies/facilities/': 'Create facility',
            },
        }
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_all_view(request):
    """The company's full backup (see full_export.py): JSON by default,
    an Excel workbook with ?file=xlsx (&lang=tr for Turkish sheets; DRF reserves ?format=)."""
    from .full_export import build_backup, backup_workbook_response
    company = get_current_company(request.user)
    inventory = None
    if request.query_params.get('inventory_id') not in (None, ''):
        from .inventory_link import InventorySelectionError, resolve_inventory
        try:
            inventory = resolve_inventory(company, request.query_params.get('inventory_id'))
        except InventorySelectionError as exc:
            return Response(exc.payload(), status=400)
    data = build_backup(request.user, company, inventory)
    if request.query_params.get('file') == 'xlsx':
        return backup_workbook_response(data, request.query_params.get('lang') == 'tr')
    return Response(data)



def _drop_proof_file(entry):
    """Delete an entry's proof file from storage — unless another entry still
    points at it (a questionnaire row rebuilt for the same source shares the
    file of the row it replaced)."""
    if not entry.proof_document:
        return
    name = entry.proof_document.name
    if not EmissionEntry.objects.filter(proof_document=name).exclude(pk=entry.pk).exists():
        entry.proof_document.delete(save=False)


@api_view(['GET', 'POST', 'DELETE'])
@permission_classes([IsAuthenticated, NotAuditorForWrites])
def download_proof_document(request, pk):
    """
    An emission entry's proof document.

    GET serves it via Django's own file storage (works the same in DEBUG and
    production, unlike the raw /media/ URL — only served when DEBUG=True and
    with no access control at all when it is). Scoped to the requester's own
    company so one company's proof documents can never be fetched by
    guessing/incrementing the entry id. A file that is recorded but no longer
    in storage (e.g. a server disk wiped by a redeploy) answers 410
    'proof_missing' instead of a 500.

    POST (multipart 'proof_document') attaches or replaces the proof of an
    existing entry — the invoice often arrives after the figure was entered,
    and chat/questionnaire entries have no upload step. DELETE removes it.
    Both follow the entry-change rule (own entries for data entry, any for
    owner/admin/manager) and do not touch the amount or its approval.
    """
    company = get_current_company(request.user)
    try:
        entry = EmissionEntry.objects.get(pk=pk, company=company) if company else None
    except EmissionEntry.DoesNotExist:
        entry = None
    if not entry:
        return Response({'error': 'Entry not found'}, status=404)

    if request.method in ('POST', 'DELETE'):
        from companies.permissions import current_role
        if entry.user_id != request.user.id and current_role(request.user) not in APPROVER_ROLES:
            return Response({'error': 'Only the person who entered this record, or an owner, admin '
                                      'or manager, can change its proof document.'}, status=403)
        old_name = entry.proof_document.name.rsplit('/', 1)[-1] if entry.proof_document else ''
        if request.method == 'DELETE':
            _drop_proof_file(entry)
            entry.proof_document = None
            entry.save(update_fields=['proof_document', 'updated_at'])
            _log_entry(request, 'entry_updated', entry, f'{_entry_summary(entry)} · Kanıt kaldırıldı: {old_name}')
            return Response(status=204)
        upload = request.FILES.get('proof_document')
        if not upload:
            return Response({'error': 'Choose a file to upload.', 'code': 'proof_required'}, status=400)
        serializer = EmissionEntrySerializer()
        try:
            serializer.validate_proof_document(upload)
        except Exception as exc:  # serializers.ValidationError
            detail = getattr(exc, 'detail', [str(exc)])
            return Response({'proof_document': detail}, status=400)
        _drop_proof_file(entry)
        entry.proof_document = upload
        entry.save(update_fields=['proof_document', 'updated_at'])
        _log_entry(request, 'entry_updated', entry,
                   f'{_entry_summary(entry)} · Kanıt eklendi: {entry.proof_document.name.rsplit("/", 1)[-1]}')
        return Response(EmissionEntrySerializer(entry, context={'request': request}).data)

    if not entry.proof_document:
        return Response({'error': 'This entry has no proof document'}, status=404)
    if not entry.proof_document.storage.exists(entry.proof_document.name):
        return Response({
            'error': 'The proof file is no longer on the server. Please upload it again.',
            'code': 'proof_missing',
        }, status=410)

    from django.http import FileResponse
    return FileResponse(
        entry.proof_document.open('rb'),
        as_attachment=True,
        filename=entry.proof_document.name.rsplit('/', 1)[-1],
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def approve_entry_view(request, pk):
    """Approve or reject an emission entry (manager/admin only)"""
    from companies.utils import get_current_company
    company = get_current_company(request.user)
    if not company:
        return Response({'error': 'No company'}, status=403)

    # Fix #34: Enforce manager/admin role — previously any company member
    # (including data_entry and auditor) could approve entries via this endpoint.
    APPROVER_ROLES = {'owner', 'admin', 'manager'}
    membership = request.user.company_memberships.filter(
        company=company, is_active=True
    ).first()
    if not membership or membership.role not in APPROVER_ROLES:
        return Response({'error': 'Only managers and admins can approve entries'}, status=403)

    try:
        entry = EmissionEntry.objects.get(pk=pk, company=company)
    except EmissionEntry.DoesNotExist:
        return Response({'error': 'Entry not found'}, status=404)

    # Refused before anything is written, whatever the action: an entry that is not assigned to an inventory
    # cannot be approved, rejected or reviewed until its ownership is resolved by a separately approved
    # process (it stays as it is, pending or approved), and neither can one of a signed or completed inventory.
    from questionnaire.immutability import assert_entry_mutable
    assert_entry_mutable(entry)

    action = request.data.get('action')  # 'approve' or 'reject'
    if entry.delete_requested and entry.status == 'approved':
        return _review_delete_request(request, company, entry, action)
    # An inventory answer's rows are reviewed together: the waiting rows of
    # that answer are approved (or rejected) as one, and approving them
    # replaces the approved rows they were waiting next to. Only the rows the SAME inventory owns
    # (inventory_id == entry.inventory_id) are ever grouped: never a selection by company, year or text.
    from questionnaire.step_entries import entry_group, owned_step_entries
    group = entry_group(entry.description) if entry.status == 'submitted' else None
    siblings = list(owned_step_entries(entry.inventory_id, group)) if group else [entry]
    if action == 'approve':
        if group:
            waiting = [e for e in siblings if e.status == 'submitted']
            # A proof attached to the approved row stays with its source.
            for old in siblings:
                if old.status == 'approved' and old.proof_document:
                    for w in waiting:
                        if (not w.proof_document and w.emission_factor_id == old.emission_factor_id
                                and w.facility_id == old.facility_id):
                            type(w).objects.filter(pk=w.pk).update(proof_document=old.proof_document.name)
                            w.proof_document = old.proof_document.name
                            if w.pk == entry.pk:
                                entry.proof_document = old.proof_document.name
            for old in siblings:
                if old.status == 'approved':
                    old.delete()
            for other in waiting:
                if other.pk != entry.pk:
                    other.status, other.approved_by, other.approved_at = 'approved', request.user, timezone.now()
                    other.save()
        elif entry.replaces_entry_id:
            # A change to an approved form entry: it takes the approved one's
            # place (and its proof, when no new one was attached).
            old = entry.replaces_entry
            if old is not None:
                if not entry.proof_document and old.proof_document:
                    entry.proof_document = old.proof_document.name
                old.delete()
            entry.replaces_entry = None
        entry.status = 'approved'
        entry.approved_by = request.user
        # Fix #50: django.utils.timezone.now() returns a timezone-aware datetime.
        # datetime.now() is naive — with USE_TZ=True Django raises RuntimeWarning
        # and may store an incorrect timestamp.
        entry.approved_at = timezone.now()
        entry.save()
        from .notifications import notify_entry_reviewed
        notify_entry_reviewed(entry, approved=True, reviewer=request.user)
        if group:
            _log_answer_review(request, 'entry_approved', entry, group, waiting)
        else:
            _log_entry(request, 'entry_approved', entry, _entry_summary(entry))
        return Response({'status': 'approved'})
    elif action == 'reject':
        for other in siblings:
            if other.pk != entry.pk and other.status == 'submitted':
                other.status, other.rejected_reason = 'draft', request.data.get('reason', '')
                other.save()
        entry.status = 'draft'
        entry.rejected_reason = request.data.get('reason', '')
        entry.save()
        from .notifications import notify_entry_reviewed
        notify_entry_reviewed(entry, approved=False, reviewer=request.user)
        if group:
            _log_answer_review(request, 'entry_rejected', entry, group,
                               [e for e in siblings if e.status == 'draft' or e.pk == entry.pk],
                               reason=entry.rejected_reason)
        else:
            _log_entry(request, 'entry_rejected', entry, _entry_summary(entry), reason=entry.rejected_reason)
        return Response({'status': 'rejected'})
    return Response({'error': 'action must be approve or reject'}, status=400)


def _review_delete_request(request, company, entry, action):
    """An approver accepts (the entry is deleted) or refuses (it stays) a
    data-entry member's request to delete an approved entry. An inventory
    answer's rows go together, as when an answer's change is reviewed."""
    from questionnaire.step_entries import entry_group, owned_step_entries
    group = entry_group(entry.description)
    # Only the rows the same inventory owns (the caller already refused an unassigned entry).
    rows = ([e for e in owned_step_entries(entry.inventory_id, group) if e.delete_requested]
            if group else [entry])
    if action == 'approve':
        for e in rows:
            _log_entry(request, 'entry_deleted', e, _entry_summary(e), status_before='approved')
        author = entry.user
        _drop_waiting_changes(rows)
        for e in rows:
            e.delete()
        if author is not None and author.pk != request.user.pk:
            from .notifications import _notify, _prefs
            wants, lang = _prefs(author)
            if wants:
                _notify(author, 'entry_approved',
                        'Silme talebiniz onaylandı' if lang == 'tr' else 'Your deletion request was approved',
                        'Kayıt silindi.' if lang == 'tr' else 'The entry was deleted.',
                        f'/dashboard?tab=emissions&year={entry.year}', company_id=company.pk)
        return Response({'status': 'deleted'})
    if action == 'reject':
        EmissionEntry.objects.filter(pk__in=[e.pk for e in rows]).update(delete_requested=False)
        reason = (request.data.get('reason') or '').strip()
        _log_entry(request, 'entry_delete_refused', entry, _entry_summary(entry), reason=reason)
        from .notifications import notify_delete_refused
        notify_delete_refused(entry, reason, request.user)
        return Response({'status': 'kept'})
    return Response({'error': 'action must be approve or reject'}, status=400)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def by_facility_view(request):
    """Emissions breakdown by facility"""
    from companies.utils import get_current_company
    from django.db.models import Sum
    company = get_current_company(request.user)
    if not company:
        return Response([])

    year = year_from_query(request, 'year', datetime.now().year)
    inventory, year, err = _inventory_scope(request, company, year)
    if err is not None:
        return err
    if inventory is not None:
        from .inventory_scope import entries_of
        base = entries_of(inventory)
    else:
        base = EmissionEntry.objects.filter(company=company, year=year)
    data = (
        base
        .filter(facility__isnull=False, status='approved')
        .values('facility__name', 'facility__id')
        .annotate(total_kg=Sum('calculated_co2e_kg'))
        .order_by('-total_kg')
    )
    return Response([{
        'facility_id': d['facility__id'],
        'facility_name': d['facility__name'],
        'total_kg': float(d['total_kg']),
        'total_tonne': float(d['total_kg']) / 1000,
    } for d in data])


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pending_entries_view(request):
    """List pending emission entries for current company (for review)"""
    company = get_current_company(request.user)
    if not company:
        return Response([])
    from django.db.models import Q
    entries = EmissionEntry.objects.filter(
        Q(status='submitted') | Q(status='approved', delete_requested=True), company=company,
    ).select_related('emission_factor', 'facility', 'user', 'replaces_entry').order_by('-created_at')

    from .serializers import EmissionEntrySerializer
    from .duplicates import find_annual_overlap
    from .inventory import ANNUAL_PREFIX
    data = EmissionEntrySerializer(entries, many=True, context={"request": request}).data
    # The author may have been warned that the year's inventory already holds
    # this source as an annual amount, and sent it anyway: the approver has to
    # see the same warning, or one "Onayla" counts the consumption twice.
    for row, entry in zip(data, entries):
        row['overlap_warning'] = None
        if entry.status == 'submitted' and not (entry.description or '').startswith(ANNUAL_PREFIX):
            overlap = find_annual_overlap(company, entry.emission_factor, entry.year, entry.facility,
                                          inventory=entry.inventory)
            if overlap:
                row['overlap_warning'] = {'tr': overlap['tr'], 'en': overlap['en']}
    return Response(data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def scope3_categories_view(request):
    """Return the Scope 3 category registry as JSON.
    Categories are sorted by ghg_number (1-15), with water (ghg_number: None) at the end.
    """
    categories = []
    for key, cat in SCOPE3_CATEGORIES.items():
        subtypes = [
            {
                'key': st_key,
                'unit': st_val['unit'],
                'name_en': st_val['name_en'],
                'name_tr': st_val['name_tr'],
            }
            for st_key, st_val in cat['subtypes'].items()
        ]
        categories.append({
            'key': key,
            'ghg_number': cat['ghg_number'],
            'name_en': cat['name_en'],
            'name_tr': cat['name_tr'],
            'subtypes': subtypes,
        })

    # Sort by ghg_number (1-15), with None (water) at the end
    categories.sort(key=lambda c: (c['ghg_number'] is None, c['ghg_number'] or 0))

    return Response({'categories': categories})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_excel_view(request):
    """Export emission entries as Excel (xlsx)"""
    from openpyxl import Workbook
    year = year_from_query(request, 'year', datetime.now().year)
    company = get_current_company(request.user)
    # Fix #59: Added 'facility' to select_related — same N+1 pattern as Bug #56
    # (export_csv_view). Only emission_factor was pre-fetched; accessing e.facility
    # inside the loop fired one extra SQL query per entry that had a facility set.
    # Also replaced str(e.facility) (Django __str__) with e.facility.name so the
    # Excel cell contains the plain facility name, consistent with the CSV export.
    inventory, year, err = _inventory_scope(request, company, year)
    if err is not None:
        return err
    if inventory is not None:
        from .inventory_scope import entries_of
        entries = entries_of(inventory).select_related('emission_factor', 'facility', 'user')
    else:
        entries = (
            EmissionEntry.objects
            .filter(company=company, year=year)
            .select_related('emission_factor', 'facility', 'user')
            if company else EmissionEntry.objects.none()
        )

    lang = 'tr' if request.query_params.get('lang') == 'tr' else 'en'
    from .inventory import counted_custom_requests
    header, rows = _export_rows(entries.order_by('month', 'id'), lang,
                                counted_custom_requests(company, year, inventory).select_related('facility').order_by('month', 'id'))
    wb = Workbook()
    ws = wb.active
    ws.title = f'Emisyonlar {year}' if lang == 'tr' else f'Emissions {year}'
    ws.append(header)
    for row in rows:
        ws.append(row)
    # A total that contains an unverified recycling credit says so, under the data.
    from .inventory import avoided_credit, avoided_credit_note
    _credit = avoided_credit_note(avoided_credit(entries.filter(status='approved')), lang == 'tr')
    if _credit:
        ws.append([])
        ws.append([_credit])

    response = HttpResponse(content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    response['Content-Disposition'] = f'attachment; filename="emissions_{year}.xlsx"'
    wb.save(response)
    return response
