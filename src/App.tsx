import { useEffect } from 'react';
import { AARReportModal } from './components/aar/AARReportModal';
import { AbgaModal } from './components/AbgaModal';
import { ChestXrayModal } from './components/modals/ChestXrayModal';
import { IncubatorViewport } from './components/IncubatorViewport';
import { ServoNScreen } from './components/ventilator/ServoNScreen';
import { useVentilatorStore } from './store/useVentilatorStore';
import { nicuAudioEngine } from './utils/nicuAudioEngine';

let activeSimRafId = 0;

export default function App() {
  const sessionEpoch = useVentilatorStore((s) => s.sessionEpoch);

  useEffect(() => {
    const handleFirstGesture = () => {
      nicuAudioEngine.unlock();
    };

    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      nicuAudioEngine.dispose();
    };
  }, []);

  // Unified single simulation rAF loop with strict rafId guard
  useEffect(() => {
    if (activeSimRafId !== 0) {
      cancelAnimationFrame(activeSimRafId);
      activeSimRafId = 0;
    }

    let isDisposed = false;
    let lastTime = performance.now();

    const stepSimulation = (now: number) => {
      if (isDisposed) return;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.1);
      useVentilatorStore.getState().tickSimulation(dt);
      activeSimRafId = requestAnimationFrame(stepSimulation);
    };

    activeSimRafId = requestAnimationFrame(stepSimulation);

    return () => {
      isDisposed = true;
      if (activeSimRafId !== 0) {
        cancelAnimationFrame(activeSimRafId);
        activeSimRafId = 0;
      }
    };
  }, [sessionEpoch]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0f14] text-slate-100">
      {/* Main Split Workspace: Left 70% Getinge Servo-n UI + Right 30% Lightweight 3D Viewport */}
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left 70%: Getinge Servo-n Monitor & Controls */}
        <section className="flex min-h-0 w-full flex-1 flex-col lg:w-[70%] lg:flex-none">
          <ServoNScreen />
        </section>

        {/* Right 30%: Lightweight 3D Incubator Viewport */}
        <aside className="h-64 w-full shrink-0 lg:h-auto lg:w-[30%]">
          <IncubatorViewport />
        </aside>
      </main>

      {/* Modals */}
      <AbgaModal />
      <ChestXrayModal />
      <AARReportModal />
    </div>
  );
}
