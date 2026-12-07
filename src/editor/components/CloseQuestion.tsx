/** The "not saved" question in a window's footer, as in the pixel art maker: keep working, discard, or save. */
export function CloseQuestion({
  message,
  keepLabel,
  testId,
  canSave,
  onKeep,
  onDiscard,
  onSave,
}: {
  message: string;
  keepLabel: string;
  /** The window's own prefix: `${testId}-closing`, `-keep`, `-discard`, `-save-close`. */
  testId: string;
  canSave: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  return (
    <div className="st-closing" data-testid={`${testId}-closing`}>
      <span role="alert">{message}</span>
      <span className="grow" />
      <button className="btn" onClick={onKeep} data-testid={`${testId}-keep`} autoFocus>
        {keepLabel}
      </button>
      <button className="btn btn-danger" onClick={onDiscard} data-testid={`${testId}-discard`}>
        Discard
      </button>
      <button className="btn btn-primary" disabled={!canSave} onClick={onSave} data-testid={`${testId}-save-close`}>
        Save
      </button>
    </div>
  );
}
