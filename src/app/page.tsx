import { Header } from '@/components/layout/Header';
import { BackgroundLayers } from '@/components/hero/BackgroundLayers';
import { HeroSection } from '@/components/hero/HeroSection';

export default function Home() {
  return (
    <main className="relative min-h-screen">
      <BackgroundLayers />
      <Header />
      <HeroSection />
    </main>
  );
}
