import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Header } from '@/components/layout/Header';
import { BackgroundLayers } from '@/components/hero/BackgroundLayers';
import { BreakRatioSelector } from '@/components/settings/BreakRatioSelector';
import { VolumeSlider } from '@/components/settings/VolumeSlider';
import { NotificationsToggle } from '@/components/settings/NotificationsToggle';

export const metadata: Metadata = {
  title: 'Settings | Flowtime Focus Timer',
  description: 'Customize your Flowtime Focus Timer preferences.',
};

export default function SettingsPage() {
  return (
    <main className="relative min-h-screen">
      <BackgroundLayers />
      <Header />

      {/* Page content */}
      <section className="pt-24 pb-12 px-4">
        <div className="w-full max-w-md mx-auto">
          {/* Back link */}
          <Link
            href="/"
            className="
              inline-flex items-center gap-1.5 text-sm text-foreground-muted
              hover:text-foreground transition-colors duration-200 mb-6
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded
            "
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Timer
          </Link>

          {/* Page header */}
          <div className="mb-8 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
            <h1 className="text-3xl sm:text-4xl font-semibold text-gradient mb-2">
              Settings
            </h1>
            <p className="text-foreground-muted">
              Customize your focus timer experience.
            </p>
          </div>

          {/* Settings content */}
          <div className="space-y-4">
            {/* Break Ratio Section */}
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150 motion-reduce:animate-none">
              <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl p-6 shadow-card">
                <h2 className="text-sm font-medium text-foreground-muted uppercase tracking-wider mb-4">
                  Timer
                </h2>
                <BreakRatioSelector />
              </div>
            </div>

            {/* Sound Section */}
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-300 motion-reduce:animate-none">
              <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl p-6 shadow-card">
                <h2 className="text-sm font-medium text-foreground-muted uppercase tracking-wider mb-4">
                  Sound
                </h2>
                <VolumeSlider />
              </div>
            </div>

            {/* Notifications Section */}
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 delay-[450ms] motion-reduce:animate-none">
              <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl p-6 shadow-card">
                <h2 className="text-sm font-medium text-foreground-muted uppercase tracking-wider mb-4">
                  Notifications
                </h2>
                <NotificationsToggle />
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
