import { Languages, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../i18n';
import { useAuth } from '../components/auth/AuthProvider';

const odiaLanguages = [
  { name: 'Santali', nativeName: 'ସାନ୍ତାଳୀ' },
  { name: 'Soura', nativeName: 'ସଉରା' },
  { name: 'Koya', nativeName: 'କୋୟା' },
  { name: 'Kui', nativeName: 'କୁଇ' },
  { name: 'Kuvi', nativeName: 'କୁଭି' },
  { name: 'Kishan', nativeName: 'କିଶାନ' },
  { name: 'Oraon', nativeName: 'ଓରାଓଁ' },
  { name: 'Munda', nativeName: 'ମୁଣ୍ଡା' },
  { name: 'Juang', nativeName: 'ଜୁଆଙ୍ଗ' },
  { name: 'Bonda', nativeName: 'ବୋଣ୍ଡା' },
  { name: 'Gadaba', nativeName: 'ଗଦବା' },
  { name: 'Ho', nativeName: 'ହୋ' },
  { name: 'Gondi', nativeName: 'ଗୋଣ୍ଡି' },
  { name: 'Kharia', nativeName: 'ଖଡ଼ିଆ' },
  { name: 'Didayi', nativeName: 'ଦିଦାୟୀ' },
  { name: 'Bhinijhal', nativeName: 'ଭିନିଝାଲ' },
  { name: 'Bhunjia', nativeName: 'ଭୁଞ୍ଜିଆ' },
] as const;

interface TeacherLanguageDetails {
  description: string;
  districts: string;
  resources: string;
}

interface TeacherLanguagePlan {
  confirmedLanguages: string[];
  languageDetails: Record<string, TeacherLanguageDetails>;
}

const emptyLanguagePlan: TeacherLanguagePlan = { confirmedLanguages: [], languageDetails: {} };

function isLanguageDetailsRecord(value: unknown): value is Record<string, TeacherLanguageDetails> {
  return Boolean(value && typeof value === 'object' && Object.values(value).every((details) => details
    && typeof details.description === 'string'
    && typeof details.districts === 'string'
    && typeof details.resources === 'string'));
}

function readLanguagePlan(userId: string): { plan: TeacherLanguagePlan; invalid: boolean } {
  const serialized = localStorage.getItem(`sikhyasetu-teacher-language-plan:${userId}`);
  if (!serialized) return { plan: emptyLanguagePlan, invalid: false };
  try {
    const value: unknown = JSON.parse(serialized);
    if (!value || typeof value !== 'object') throw new Error('Invalid language plan.');
    const plan = value as Partial<TeacherLanguagePlan>;
    if (!Array.isArray(plan.confirmedLanguages)
      || !plan.confirmedLanguages.every((name) => odiaLanguages.some((item) => item.name === name))
      || !isLanguageDetailsRecord(plan.languageDetails)) {
      throw new Error('Invalid language plan.');
    }
    return {
      plan: {
        confirmedLanguages: plan.confirmedLanguages,
        languageDetails: plan.languageDetails,
      },
      invalid: false,
    };
  } catch {
    return { plan: emptyLanguagePlan, invalid: true };
  }
}

export function TeacherLanguagesPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const ownerId = session?.user.id ?? 'local-teacher';
  const [initialPlan] = useState(() => readLanguagePlan(ownerId));
  const [confirmedLanguages, setConfirmedLanguages] = useState<Set<string>>(
    () => new Set(initialPlan.plan.confirmedLanguages),
  );
  const [selectedLanguage, setSelectedLanguage] = useState<typeof odiaLanguages[number] | null>(null);
  const [languageDetails, setLanguageDetails] = useState(initialPlan.plan.languageDetails);
  const [storageError, setStorageError] = useState(initialPlan.invalid);
  const [form, setForm] = useState({ description: '', districts: '', resources: '' });

  const savePlan = (next: TeacherLanguagePlan) => {
    try {
      localStorage.setItem(`sikhyasetu-teacher-language-plan:${ownerId}`, JSON.stringify(next));
      setConfirmedLanguages(new Set(next.confirmedLanguages));
      setLanguageDetails(next.languageDetails);
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  };

  const openDetails = (item: typeof odiaLanguages[number]) => {
    setSelectedLanguage(item);
    setForm(languageDetails[item.name] ?? { description: '', districts: '', resources: '' });
  };

  const saveDetails = () => {
    if (!selectedLanguage) return;
    if (savePlan({
      confirmedLanguages: [...confirmedLanguages],
      languageDetails: { ...languageDetails, [selectedLanguage.name]: form },
    })) setSelectedLanguage(null);
  };

  return (
    <div className="space-y-6">
      <div className="mb-6">
        <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">{t('teacherPortal')}</p>
        <h1 className="mt-2 text-3xl font-bold text-white">{t('teacherLanguagesTitle')}</h1>
        <p className="mt-2 max-w-3xl text-slate-300">{t('teacherLanguagesSubtitle')}</p>
        {storageError && <p className="error-panel mt-4" role="alert">{t('teacherLanguageStorageError')}</p>}
      </div>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={t('teacherLanguagesTitle')}>
        {odiaLanguages.map((item, index) => (
          <article key={item.name} className="language-card rounded-3xl p-5 transition hover:-translate-y-1">
            <div className="flex items-start justify-between gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-300"><Languages size={20} /></span>
              <span className="text-xs font-semibold text-slate-500">{String(index + 1).padStart(2, '0')}</span>
            </div>
            <h2 className="mt-5 text-xl font-bold text-white">{language === 'or' ? item.nativeName : item.name}</h2>
            <p className="mt-1 text-sm text-slate-400">{language === 'or' ? item.name : item.nativeName}</p>
            <p className="mt-4 text-xs text-slate-500">{t('teacherLanguageCardNote')}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                  confirmedLanguages.has(item.name)
                    ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300'
                    : 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300 hover:border-cyan-300 hover:bg-cyan-400/20'
                }`}
                aria-pressed={confirmedLanguages.has(item.name)}
                onClick={() => {
                  const next = new Set(confirmedLanguages);
                  if (next.has(item.name)) next.delete(item.name);
                  else next.add(item.name);
                  savePlan({
                    confirmedLanguages: [...next],
                    languageDetails,
                  });
                }}
              >
                {confirmedLanguages.has(item.name) ? t('languageConfirmed') : t('confirmLanguage')}
              </button>
              <button type="button" className="inline-flex items-center gap-1 rounded-xl border border-violet-400/40 bg-violet-400/10 px-3 py-2 text-sm font-semibold text-violet-200 transition hover:border-violet-300 hover:bg-violet-400/20" onClick={() => openDetails(item)}>
                <Plus size={15} /> {t('addLanguageDetails')}
              </button>
            </div>
          </article>
        ))}
      </section>
      {selectedLanguage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedLanguage(null); }}>
          <section className="panel w-full max-w-lg p-6" role="dialog" aria-modal="true" aria-labelledby="language-details-title">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="page-eyebrow">{t('addLanguageDetails')}</p>
                <h2 id="language-details-title" className="mt-2 text-2xl font-bold text-white">{language === 'or' ? selectedLanguage.nativeName : selectedLanguage.name}</h2>
              </div>
              <button type="button" className="theme-toggle" aria-label={t('close')} onClick={() => setSelectedLanguage(null)}><X size={18} /></button>
            </div>
            <p className="mt-3 text-sm text-slate-300">{t('languageDetailsPrompt')}</p>
            <div className="mt-5 grid gap-4">
              <label className="grid gap-2 text-sm text-slate-300">
                {t('languageDescription')}
                <textarea className="min-h-24 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm text-white outline-none focus:border-cyan-400" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder={t('languageDescriptionPlaceholder')} />
              </label>
              <label className="grid gap-2 text-sm text-slate-300">
                {t('languageDistricts')}
                <input className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm text-white outline-none focus:border-cyan-400" value={form.districts} onChange={(event) => setForm((current) => ({ ...current, districts: event.target.value }))} placeholder={t('languageDistrictsPlaceholder')} />
              </label>
              <label className="grid gap-2 text-sm text-slate-300">
                {t('languageResources')}
                <textarea className="min-h-20 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm text-white outline-none focus:border-cyan-400" value={form.resources} onChange={(event) => setForm((current) => ({ ...current, resources: event.target.value }))} placeholder={t('languageResourcesPlaceholder')} />
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="secondary-button" onClick={() => setSelectedLanguage(null)}>{t('cancel')}</button>
              <button type="button" className="primary-button" onClick={saveDetails}>{t('saveLanguageDetails')}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
