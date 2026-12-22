import { useState } from 'react';
import { Check } from 'lucide-react';
import type { UserProfile } from '../types';

interface ProfileSetupScreenProps {
  initialProfile: UserProfile;
  onSave: (updated: UserProfile) => void;
}

export function ProfileSetupScreen({ initialProfile, onSave }: ProfileSetupScreenProps) {
  const [name, setName] = useState(initialProfile.name || '');
  const [gender, setGender] = useState(initialProfile.gender || '');
  const [caste, setCaste] = useState(initialProfile.caste || '');
  const [age, setAge] = useState(initialProfile.age || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...initialProfile,
      name: name.trim(),
      gender: gender.trim(),
      caste: caste.trim(),
      age: age.trim(),
      profileCompleted: true,
    });
  };

  const handleSkip = () => {
    onSave({
      ...initialProfile,
      profileCompleted: true,
    });
  };

  return (
    <main className="relative flex min-h-screen w-full items-center justify-center bg-[#050614] px-5 py-10">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 15%, rgba(168, 85, 247, 0.2), transparent 55%)',
        }}
        aria-hidden="true"
      />

      <section className="neha-neon-panel relative z-10 w-full max-w-lg rounded-3xl p-7 sm:p-9">
        <h1 className="font-display neha-title-glow text-3xl font-semibold tracking-tight text-white">
          Set up your profile
        </h1>
        <p className="mt-2 text-sm text-slate-300/90">
          Every field is optional and saved privately on this device. You can update these details anytime in Settings.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-sky-200">
              Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="How should NEHA address you?"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#06091A] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-fuchsia-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-gender" className="block text-xs font-medium text-sky-200">
                Gender
              </label>
              <select
                id="profile-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#06091A] px-3.5 text-sm text-slate-100 focus:border-fuchsia-400 focus:outline-none"
              >
                <option value="">Prefer not to say</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Non-binary">Non-binary</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-age" className="block text-xs font-medium text-sky-200">
                Age
              </label>
              <input
                id="profile-age"
                type="number"
                min={1}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="Optional"
                className="font-mono-tabular mt-1.5 min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#06091A] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-fuchsia-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-caste" className="block text-xs font-medium text-sky-200">
              Caste
            </label>
            <input
              id="profile-caste"
              type="text"
              value={caste}
              onChange={(e) => setCaste(e.target.value)}
              placeholder="Optional"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#06091A] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-fuchsia-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-col-reverse gap-3 pt-4 sm:flex-row">
            <button
              type="button"
              onClick={handleSkip}
              className="min-h-[48px] flex-1 rounded-full border border-sky-400/35 px-5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800/70"
            >
              Skip for now
            </button>
            <button
              type="submit"
              className="neha-start-pill inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold text-white transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <Check className="h-4 w-4" />
              <span>Save</span>
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
