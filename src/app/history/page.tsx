import type { Metadata } from 'next';
import { Header } from '@/components/layout/Header';
import { BackgroundLayers } from '@/components/hero/BackgroundLayers';
import { HistoryPageContent } from '@/components/history/HistoryPageContent';

export const metadata: Metadata = {
  title: 'Session History | Flowtime Focus Timer',
  description: 'View your focus session history, track your daily streak, and see your weekly progress.',
};

export default function HistoryPage() {
  return (
    <main className="relative min-h-screen">
      <BackgroundLayers />
      <Header />

      {/* Page content */}
      <section className="pt-24 pb-12 px-4">
        <div className="w-full max-w-2xl mx-auto">
          {/* Page header */}
          <div className="mb-8 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
            <h1 className="text-3xl sm:text-4xl font-semibold text-gradient mb-2">
              Session History
            </h1>
            <p className="text-foreground-muted">
              Track your focus progress and build your streak.
            </p>
          </div>

          {/* Main content (client component) */}
          <HistoryPageContent />
        </div>
      </section>
    </main>
  );
}
