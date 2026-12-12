import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Phone,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  updateProfile,
} from 'firebase/auth';
import { useAuth } from '../context/AuthContext';
import { auth } from '../lib/firebase';
import { saveUserPrivateInfo, syncUserOnSignIn } from '../services/firestoreService';

const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+966', label: 'Saudi Arabia (+966)' },
  { code: '+1', label: 'USA / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
];

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_EXPIRY_SECONDS = 300; // 5 minutes

function mapPhoneAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Please enter a valid mobile number (e.g., 10-digit Indian mobile number).';
    case 'auth/missing-phone-number':
      return 'Please enter your mobile number.';
    case 'auth/too-many-requests':
      return 'Too many OTP requests from this device. Please wait a few minutes and try again.';
    case 'auth/invalid-verification-code':
      return 'Incorrect 6-digit OTP code. Please check your SMS and try again.';
    case 'auth/code-expired':
      return 'This OTP has expired. Please request a fresh SMS code.';
    case 'auth/operation-not-allowed':
      return 'SMS OTP login is currently unavailable. Please contact the Mehfil support team or continue with Google Sign-In.';
    case 'auth/unauthorized-domain':
      return 'This website domain is not yet authorized in Firebase Authentication. Add this domain under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/captcha-check-failed':
    case 'auth/missing-app-credential':
      return 'reCAPTCHA verification failed. Please complete the verification check and try again.';
    case 'auth/quota-exceeded':
      return 'Daily SMS OTP quota has been reached on Firebase. Please try again later or sign in with Google.';
    case 'auth/network-request-failed':
      return 'Network error while sending SMS. Please check your internet connection and retry.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Unable to complete mobile OTP verification right now.';
  }
}

interface CustomerAuthModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  onAuthenticated?: () => void;
}

export function CustomerAuthModal({
  open,
  onClose,
  title = 'Sign in to Mehfil',
  subtitle = 'Verify your mobile number via SMS OTP to place orders, track live delivery, and save your order history.',
  onAuthenticated,
}: CustomerAuthModalProps) {
  const { signInWithGoogle, authError, refreshUserContext } = useAuth();

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [fullName, setFullName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [expirySeconds, setExpirySeconds] = useState(0);

  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaHostRef = useRef<HTMLDivElement | null>(null);

  const clearRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore cleanup error
      }
      recaptchaRef.current = null;
    }
    if (recaptchaHostRef.current) {
      recaptchaHostRef.current.innerHTML = '';
    }
  };

  // Reset modal state on close / unmount
  useEffect(() => {
    if (!open) {
      clearRecaptcha();
      confirmationRef.current = null;
      setStep('phone');
      setOtpCode('');
      setErrorMsg('');
      setInfoMsg('');
      setResendSeconds(0);
      setExpirySeconds(0);
      setSendingOtp(false);
      setVerifyingOtp(false);
      setGoogleBusy(false);
    }
    return () => {
      clearRecaptcha();
    };
  }, [open]);

  // Resend countdown timer
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const t = window.setInterval(() => {
      setResendSeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendSeconds]);

  // OTP expiry countdown timer
  useEffect(() => {
    if (step !== 'otp' || expirySeconds <= 0) return;
    const t = window.setInterval(() => {
      setExpirySeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [step, expirySeconds]);

  if (!open) return null;

  const formattedE164 = () => {
    const digits = mobileNumber.replace(/\D/g, '');
    if (mobileNumber.trim().startsWith('+')) {
      return `+${digits}`;
    }
    const stripped = digits.replace(/^0+/, '');
    return `${countryCode}${stripped}`;
  };

  const handleSendOtp = async (isResend = false) => {
    setErrorMsg('');
    setInfoMsg('');
    const digits = mobileNumber.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setErrorMsg('Enter a valid mobile number (8–15 digits).');
      return;
    }

    const e164 = formattedE164();
    setSendingOtp(true);

    try {
      clearRecaptcha();
      if (!recaptchaHostRef.current) {
        throw new Error('Verification container failed to initialize. Please reopen the dialog.');
      }

      const verifier = new RecaptchaVerifier(auth, recaptchaHostRef.current, {
        size: 'invisible',
      });
      recaptchaRef.current = verifier;

      const result = await signInWithPhoneNumber(auth, e164, verifier);
      confirmationRef.current = result;
      setStep('otp');
      setOtpCode('');
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setExpirySeconds(OTP_EXPIRY_SECONDS);
      setInfoMsg(
        isResend
          ? `A fresh 6-digit SMS verification code has been sent to ${e164}.`
          : `6-digit SMS verification code sent to ${e164}.`,
      );
    } catch (err) {
      clearRecaptcha();
      setErrorMsg(mapPhoneAuthError(err));
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!confirmationRef.current) {
      setErrorMsg('Verification session expired. Please request a new OTP.');
      return;
    }
    if (expirySeconds <= 0) {
      setErrorMsg('This OTP has expired. Please click "Resend OTP" to get a new code.');
      return;
    }

    const cleanCode = otpCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setErrorMsg('Please enter the complete 6-digit OTP sent to your mobile.');
      return;
    }

    setVerifyingOtp(true);
    try {
      const credential = await confirmationRef.current.confirm(cleanCode);
      const signedInUser = credential.user;

      if (fullName.trim() && signedInUser.displayName !== fullName.trim()) {
        await updateProfile(signedInUser, { displayName: fullName.trim() });
      }

      await syncUserOnSignIn(signedInUser);
      await saveUserPrivateInfo(signedInUser.uid, {
        email: signedInUser.email || '',
        phone: signedInUser.phoneNumber || formattedE164(),
      });
      await refreshUserContext();

      clearRecaptcha();
      onAuthenticated?.();
      onClose();
    } catch (err) {
      setErrorMsg(mapPhoneAuthError(err));
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleGoogleContinue = async () => {
    setErrorMsg('');
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
      if (auth.currentUser) {
        onAuthenticated?.();
        onClose();
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white text-[#1C1917] w-full max-w-md rounded-2xl overflow-hidden shadow-2xl border border-stone-200">
        {/* Header */}
        <div className="bg-[#11100E] text-[#FAF6EF] px-6 py-5 flex items-start justify-between gap-4 border-b border-white/10">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.22em] uppercase text-[#C8A46B]">
              Mehfil Account
            </p>
            <h2 className="font-['Cormorant_Garamond'] text-2xl font-semibold mt-0.5">{title}</h2>
            <p className="text-xs text-stone-300 mt-1 leading-relaxed">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {step === 'phone' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendOtp(false);
              }}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="otp-full-name"
                  className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1"
                >
                  Your Name (Optional)
                </label>
                <input
                  id="otp-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="E.g., Mohammed Imran"
                  maxLength={80}
                  className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                />
              </div>

              <div>
                <label
                  htmlFor="otp-mobile-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1"
                >
                  Mobile Number
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Country code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="px-2.5 py-2.5 text-sm font-mono border border-stone-300 rounded-lg bg-white focus:outline-none focus:border-[#9E221D] shrink-0"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <div className="relative flex-1">
                    <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="otp-mobile-input"
                      type="tel"
                      inputMode="numeric"
                      required
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="98490 11223"
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-stone-500 mt-1.5">
                  We will send a real 6-digit SMS verification code via Firebase Authentication.
                </p>
              </div>

              {(errorMsg || authError) && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg || authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={sendingOtp}
                className="w-full py-3 px-4 bg-[#9E221D] hover:bg-[#841B17] disabled:opacity-60 text-white text-xs font-semibold tracking-wider uppercase rounded-lg transition-colors inline-flex items-center justify-center gap-2"
              >
                {sendingOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending SMS OTP...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Send SMS OTP</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
              {infoMsg && (
                <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="otp-code-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-stone-500"
                  >
                    Enter 6-Digit SMS OTP
                  </label>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-mono ${
                      expirySeconds <= 30 ? 'text-red-700 font-semibold' : 'text-stone-500'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {expirySeconds > 0 ? `Expires in ${formatTimer(expirySeconds)}` : 'OTP Expired'}
                  </span>
                </div>
                <input
                  id="otp-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="w-full px-4 py-3 text-center text-xl font-mono tracking-[0.45em] border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                />
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={verifyingOtp || expirySeconds <= 0 || otpCode.length !== 6}
                className="w-full py-3 px-4 bg-[#9E221D] hover:bg-[#841B17] disabled:opacity-50 text-white text-xs font-semibold tracking-wider uppercase rounded-lg transition-colors inline-flex items-center justify-center gap-2"
              >
                {verifyingOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying OTP...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Verify &amp; Sign In</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    clearRecaptcha();
                    confirmationRef.current = null;
                    setStep('phone');
                    setOtpCode('');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className="text-stone-600 hover:text-[#1C1917] underline"
                >
                  Change mobile number
                </button>
                <button
                  type="button"
                  disabled={resendSeconds > 0 || sendingOtp}
                  onClick={() => void handleSendOtp(true)}
                  className="inline-flex items-center gap-1 font-medium text-[#9E221D] disabled:text-stone-400 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {/* Invisible reCAPTCHA container for Firebase Phone Auth */}
          <div ref={recaptchaHostRef} />

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-stone-200" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
              <span className="bg-white px-3 text-stone-400">Or continue with</span>
            </div>
          </div>

          <button
            type="button"
            disabled={googleBusy || sendingOtp || verifyingOtp}
            onClick={() => void handleGoogleContinue()}
            className="w-full py-2.5 px-4 bg-[#1C1917] hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg transition-colors"
          >
            {googleBusy ? 'Connecting to Google...' : 'Continue with Google Account'}
          </button>
        </div>
      </div>
    </div>
  );
}
