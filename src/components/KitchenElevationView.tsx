import type { InstallCountertop, InstallWall, Job, Unit } from '../types';
import { buildKitchenAiPrompt } from '../lib/kitchenScene';

interface Props {
  job: Job;
  units: Unit[];
  tops: InstallCountertop[];
  walls: InstallWall[];
  roomName: string;
}

export function KitchenElevationView({ job, units, tops, walls, roomName }: Props) {
  const downloadPrompt = () => {
    const text = buildKitchenAiPrompt({
      units,
      tops,
      walls,
      job,
      roomName,
      angleLabel: 'standing in the open part of the room, looking at the cupboard fronts',
    });
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${roomName || 'kitchen'}-ai-prompt.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="card kitchen-elevation">
      <h2>AI picture prompt</h2>
      <p className="hint">
        Download a prompt for an image AI. It first asks you to upload board and tops texture
        photos, and what colour the kickplate must be. It asks for an ultra-realistic
        interior photograph (not a CGI render). It includes a drawer and door checklist
        (equal sizes per cupboard — not graduated drawers). Grain is listed where it matters.
        Walls are listed only where you drew them on this install plan. Open sides stay open.
      </p>
      <div className="install-layout-layer-switch">
        <button type="button" className="btn btn-primary" onClick={downloadPrompt}>
          Download AI prompt
        </button>
      </div>
    </section>
  );
}
