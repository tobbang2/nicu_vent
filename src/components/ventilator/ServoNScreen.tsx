import { SeeHintBanner } from '../SeeHintBanner';
import { ServoNDialBar } from './ServoNDialBar';
import { ServoNModeModal } from './ServoNModeModal';
import { ServoNNumericsColumn } from './ServoNNumericsColumn';
import { ServoNQuickToolbar } from './ServoNQuickToolbar';
import { ServoNStatusHeader } from './ServoNStatusHeader';
import { ServoNSuctionPanel } from './ServoNSuctionPanel';
import { ServoNTopSlimBar } from './ServoNTopSlimBar';
import { ServoNWaveformArea } from './ServoNWaveformArea';

export function ServoNScreen() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0f14] text-slate-100">
      {/* 1. Top Patient Vitals & Training Control Slim Bar */}
      <ServoNTopSlimBar />

      {/* 2. SEE Mode Clinical Guidance Strip (hidden in HIDE mode) */}
      <SeeHintBanner />

      {/* 3. Servo-n Status Header Bar ([Neonate | Invasive] PC + Alarms + Audio Pause) */}
      <ServoNStatusHeader />

      {/* 4. Servo-n Central Main Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* 4a. Left Vertical Quick Toolbar (~88px) */}
        <ServoNQuickToolbar />

        {/* 4b. Center Real-Time Waveforms (74%) + Suction Support Panel */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0f14]">
          <ServoNSuctionPanel />
          <ServoNWaveformArea />
        </div>

        {/* 4c. Right Vertical Large Numerics Column (26%) */}
        <ServoNNumericsColumn />
      </div>

      {/* 5. Bottom Direct Access Bar (5 Blue Tiles) + 2-Step Rotary Dial */}
      <ServoNDialBar />

      {/* 6. Ventilation Mode Selection Overlay Popup */}
      <ServoNModeModal />
    </div>
  );
}
