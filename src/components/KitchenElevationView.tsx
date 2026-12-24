import type { InstallCountertop, InstallWall, Job, Unit } from '../types';
import {
  buildKitchenAiPrompt,
  KITCHEN_AI_PROMPT_VIEWS,
  type KitchenAiPromptView,
} from '../lib/kitchenScene';

interface Props {
  job: Job;
  units: Unit[];
  tops: InstallCountertop[];
  walls: InstallWall[];
  roomName: string;
}

export function KitchenElevationView({ job, units, tops, walls, roomName }: Props) {
  const downloadPrompt = (viewId: KitchenAiPromptView) => {
    const view = KITCHEN_AI_PROMPT_VIEWS.find((item) => item.id === viewId) ?? KITCHEN_AI_PROMPT_VIEWS[0];
    const text = buildKitchenAiPrompt({
      units,
      tops,
      walls,
      job,
      roomName,
      angleLabel: view.angleLabel,
    });
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${roomName || 'kitchen'}-ai-prompt-${view.fileSuffix}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="card kitchen-elevation">
      <h2>AI picture prompt</h2>
      <p className="hint">
        Download a prompt for an image AI. Front view is square-on to the doors. The other two
        prompts are the same kitchen from 45° to the right or 45° to the left, as you face the
        fronts. Each prompt first asks you to upload board and tops texture photos, and what
        colour the kickplate must be. It asks for an ultra-realistic interior photograph (not a
        CGI render). It includes a drawer and door checklist (equal sizes per cupboard — not
        graduated drawers). Grain is listed where it matters. Walls are listed only where you
        drew them on this install plan. Open sides stay open.
      </p>
      <div className="kitchen-ai-prompt-actions">
        {KITCHEN_AI_PROMPT_VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className={view.id === 'front' ? 'btn btn-primary' : 'btn btn-secondary'}
            onClick={() => downloadPrompt(view.id)}
          >
            {view.buttonLabel}
          </button>
        ))}
      </div>
    </section>
  );
}
