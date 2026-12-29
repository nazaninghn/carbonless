'use client';

import { authErrorMessage } from '@/lib/authErrors';
import { api, markSessionActive } from '@/lib/utils/api';
import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { CheckCircle2, XCircle, Loader2, Mail } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api';
const CODE_LENGTH = 6;

function VerifyContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const email = searchParams.get('email') || '';
  // Set by the register page when the backend reported email_sent === false.
  const mailFailed = searchParams.get('mail') === 'failed';
  const { language } = useLanguage();
  const tr = language === 'tr';

  const [digits, setDigits] = useState(Array(CODE_LENGTH).fill(''));
  const [status, setStatus] = useState('idle'); // idle | verifying | success | error
  const [message, setMessage] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [resendState, setResendState] = useState('idle'); // idle | sending | sent
  const inputRefs = useRef([]);

  const code = digits.join('');

  const handleDigitChange = (index, value) => {
    // The phone's keyboard suggestion ("from Mail / Messages") puts the whole
    // code into one box: spread it over the boxes from here.
    const all = value.replace(/\D/g, '');
    if (all.length > 1) {
      setDigits(prev => {
        const next = [...prev];
        for (let i = 0; i < all.length && index + i < CODE_LENGTH; i++) next[index + i] = all[i];
        return next;
      });
      setStatus('idle');
      setMessage('');
      inputRefs.current[Math.min(index + all.length, CODE_LENGTH - 1)]?.focus();
      return;
    }
    const clean = all.slice(-1);
    setDigits(prev => {
      const next = [...prev];
      next[index] = clean;
      return next;
    });
    setStatus('idle');
    setMessage('');
    if (clean && index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(CODE_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setDigits(next);
    inputRefs.current[Math.min(pasted.length, CODE_LENGTH - 1)]?.focus();
  };

  const handleVerify = async (e) => {
    e?.preventDefault();
    if (code.length !== CODE_LENGTH || !email) return;
    setStatus('verifying');
    setMessage('');
    try {
      const res = await api.verifyEmailCode(email, code);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.access) {
        // Signed in by the verification itself: continue into the app the
        // same way a login does (back to a pending team invite, if any).
        markSessionActive();
        document.cookie = 'carbonless_mode_chosen=1; path=/; SameSite=Lax';
        let inviteToken = null;
        try { inviteToken = sessionStorage.getItem('pendingInviteToken'); } catch {}
        setSignedIn(true);
        setStatus('success');
        setMessage(tr ? 'E-posta doğrulandı. Hesabınıza yönlendiriliyorsunuz…' : 'Email verified. Taking you to your account…');
        setTimeout(() => {
          window.location.href = inviteToken
            ? `/accept-invite?token=${encodeURIComponent(inviteToken)}`
            : '/dashboard/select';
        }, 1200);
      } else if (res.ok) {
        setStatus('success');
        setMessage(tr ? 'E-posta başarıyla doğrulandı! Artık giriş yapabilirsiniz.' : 'Email verified! You can now log in.');
      } else {
        setStatus('error');
        setMessage(authErrorMessage(data, tr, tr ? 'Doğrulama başarısız.' : 'Verification failed.'));
        setDigits(Array(CODE_LENGTH).fill(''));
        inputRefs.current[0]?.focus();
      }
    } catch {
      setStatus('error');
      setMessage(tr ? 'Bağlantı hatası. Lütfen tekrar deneyin.' : 'Connection error. Please try again.');
    }
  };

  // Auto-submit once all 6 digits are filled
  useEffect(() => {
    if (code.length === CODE_LENGTH && status === 'idle') {
      handleVerify();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const handleResend = async () => {
    if (!email || resendState === 'sending') return;
    setResendState('sending');
    try {
      const res = await fetch(`${API_BASE}/accounts/resend-verification/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, language }),
      });
      if (res.status === 429) {
        const data = await res.json().catch(() => ({ code: 'rate_limited' }));
        setResendState('idle');
        setStatus('error');
        setMessage(authErrorMessage({ ...data, code: 'rate_limited' }, tr));
        return;
      }
    } catch {
      // Fall through — resendState still flips to 'sent' since the
      // endpoint never reveals whether the email exists either way
    }
    setResendState('sent');
    setDigits(Array(CODE_LENGTH).fill(''));
    setStatus('idle');
    setMessage('');
    inputRefs.current[0]?.focus();
    setTimeout(() => setResendState('idle'), 30_000);
  };

  return (
    <main className="min-h-screen bg-[#F1FCF2] flex flex-col items-center justify-center px-4 max-[359px]:px-3">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="flex justify-center mb-8">
          <Link href="/" className="flex min-h-11 items-center gap-2">
            <Image src="/carbonless.webp" alt="Carbonless" width={40} height={40} className="h-10 w-10" />
            <span className="text-[18px] font-bold text-[#072C0E]">Carbonless</span>
          </Link>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-[#DEFAE1] bg-white p-5 max-[359px]:p-4 sm:p-8 shadow-sm text-center">
          {status === 'success' ? (
            <>
              <div className="h-16 w-16 rounded-full bg-[#DEFAE1] flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="h-8 w-8 text-[#2ABD41]" />
              </div>
              <h1 className="text-[20px] font-bold text-[#072C0E]">{tr ? 'E-posta Doğrulandı!' : 'Email Verified!'}</h1>
              <p className="mt-2 text-[14px] text-[#072C0E]/50">{message}</p>
              {signedIn ? (
                <Loader2 className="mx-auto mt-6 h-6 w-6 animate-spin text-[#2ABD41]" aria-hidden />
              ) : (
                <Link href="/login"
                  className="mt-6 inline-flex items-center gap-2 rounded-full btn-primary px-6 py-3 text-[14px] font-bold transition">
                  {tr ? 'Girişe Devam Et' : 'Continue to Login'}
                </Link>
              )}
            </>
          ) : (
            <>
              <div className="h-16 w-16 rounded-full bg-amber-50 flex items-center justify-center mx-auto mb-4">
                <Mail className="h-8 w-8 text-amber-500" />
              </div>
              <h1 className="text-[20px] font-bold text-[#072C0E]">{tr ? 'Doğrulama Kodunu Girin' : 'Enter Verification Code'}</h1>
              {mailFailed ? (
                // The server told us the mail never left. Saying "we sent a
                // code" here would be a lie that leaves the user refreshing
                // their inbox indefinitely.
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-left">
                  <p className="text-[13px] font-semibold text-red-700">
                    {tr ? 'Doğrulama e-postasını gönderemedik.' : "We couldn't send the verification email."}
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-red-600">
                    {tr
                      ? 'Hesabınız oluşturuldu, ancak posta sunucumuz mesajı reddetti. Aşağıdaki "Kodu tekrar gönder" seçeneğini deneyin — yine başarısız olursa, hesabınızı manuel olarak etkinleştirmemiz için lütfen destek ekibiyle iletişime geçin.'
                      : 'Your account was created, but our mail server rejected the message. Try "Resend code" below — if it still fails, please contact support so we can activate your account manually.'}
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-[14px] text-[#072C0E]/50">
                  {email
                    ? (tr
                        ? <>6 haneli kod <span className="font-semibold text-[#072C0E]">{email}</span> adresine gönderildi.</>
                        : <>We sent a 6-digit code to <span className="font-semibold text-[#072C0E]">{email}</span>.</>)
                    : (tr ? 'E-posta adresinize 6 haneli bir kod gönderdik.' : 'We sent a 6-digit code to your email address.')}
                </p>
              )}

              <form onSubmit={handleVerify} className="mt-6">
                <div className="flex justify-center gap-1.5 max-[359px]:gap-1 sm:gap-2" onPaste={handlePaste}>
                  {digits.map((d, i) => (
                    <input
                      key={i}
                      ref={el => { inputRefs.current[i] = el; }}
                      type="text"
                      inputMode="numeric"
                      // The first box takes the phone's one-time-code suggestion
                      // (the whole code), so it is not limited to one digit.
                      autoComplete={i === 0 ? 'one-time-code' : 'off'}
                      maxLength={i === 0 ? CODE_LENGTH : 1}
                      aria-label={tr ? `Doğrulama kodu, hane ${i + 1}/${CODE_LENGTH}` : `Verification code, digit ${i + 1} of ${CODE_LENGTH}`}
                      value={d}
                      onChange={e => handleDigitChange(i, e.target.value)}
                      onKeyDown={e => handleKeyDown(i, e)}
                      disabled={status === 'verifying'}
                      className={`h-12 min-w-0 max-w-11 flex-1 rounded-xl border text-center text-[18px] font-bold text-[#072C0E] outline-none transition focus:ring-2 focus:ring-[#2ABD41] ${
                        status === 'error' ? 'border-red-300 bg-red-50' : 'border-[#DEFAE1] bg-white'
                      }`}
                    />
                  ))}
                </div>

                {status === 'error' && (
                  <p className="mt-3 text-[13px] font-semibold text-red-600">{message}</p>
                )}
                {status === 'verifying' && (
                  <p className="mt-3 flex items-center justify-center gap-2 text-[13px] text-[#072C0E]/50">
                    <Loader2 className="h-4 w-4 animate-spin" /> {tr ? 'Doğrulanıyor...' : 'Verifying...'}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={code.length !== CODE_LENGTH || status === 'verifying'}
                  className="mt-5 w-full rounded-full btn-primary px-6 py-3 text-[14px] font-bold transition"
                >
                  {tr ? 'Doğrula' : 'Verify'}
                </button>
              </form>

              <button
                onClick={handleResend}
                disabled={resendState === 'sending' || !email}
                className="mt-1 py-3 text-[13px] font-medium text-[#2ABD41] hover:underline disabled:opacity-50"
              >
                {resendState === 'sending'
                  ? (tr ? 'Gönderiliyor...' : 'Sending...')
                  : resendState === 'sent'
                    ? (tr ? 'Kod gönderildi — e-postanızı kontrol edin' : 'Code sent — check your email')
                    : (tr ? 'Kod almadınız mı? Tekrar gönder' : "Didn't get a code? Resend")}
              </button>

              <div className="mt-6">
                <Link href="/login"
                  className="inline-flex items-center gap-2 rounded-full border-2 border-[#DEFAE1] px-6 py-3 text-[14px] font-semibold text-[#072C0E]/70 hover:border-[#072C0E]/30 transition">
                  {tr ? 'Girişe Dön' : 'Back to Login'}
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-[#2ABD41]" /></div>}>
      <VerifyContent />
    </Suspense>
  );
}
