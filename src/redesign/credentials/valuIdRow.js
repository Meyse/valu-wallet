// The Valu ID row on Home (direction A of valuid-status.html, picked by Max 2026-12-15): a row in
// the form of the identity check row (identityRow.js), above it, while the free Valu ID of the
// profile is being made, when it is ready (until the user opens it) and when it was not made. A tap
// opens a sheet with the hexagon, the title, the text and the ID. Pure: fixed plain texts only.
// States (ID record of state/profileLook.js, kept by state/valuIdClaim.js):
//   registering:  claiming / registering, for TAKING_LONGER_MS after the claim
//   takingLonger: claiming / registering after that, or at once when the Valu server has no job
//                 for it (server 'none'): the app keeps checking, nothing to do
//   ready:        registered and not opened yet (seen): "Done" removes the row
//   failed:       failed (the server failed the job, or the chain never had it): "Choose another
//                 Valu ID" (Create your Valu ID in retry mode)
// No row: no ID (Skip), refused (Customize your profile and Welcome to ValuMe say it), registered
// and seen.
// Sheet buttons (DESIGN.md): at most one filled white button; registering and taking longer have
// none (the app reads the state by itself).

export const TAKING_LONGER_MS = 10 * 60 * 1000;

export const VALU_ID_ROW = Object.freeze({
  REGISTERING: 'registering',
  TAKING_LONGER: 'takingLonger',
  READY: 'ready',
  FAILED: 'failed',
});

// "Started 2 min ago." (nothing without a claim time).
export const startedText = (claimedAt, now) => {
  if (claimedAt == null || !Number.isFinite(claimedAt)) return '';
  const min = Math.floor(Math.max(0, now - claimedAt) / 60000);
  if (min < 1) return 'Started just now. ';
  if (min < 120) return `Started ${min} min ago. `;
  const hours = Math.floor(min / 60);
  return `Started ${hours} hours ago. `;
};

// id: the ID record (valuIdOf form) or null. Returns {state, title, line, fqn, sheet: {title, body,
// primary?}} or null (no row).
export const valuIdRowFor = (id, now = Date.now()) => {
  if (!id?.fqn) return null;
  switch (id.status) {
    case 'claiming':
    case 'registering': {
      const late = id.server === 'none' || (id.claimedAt != null && now - id.claimedAt >= TAKING_LONGER_MS);
      return late
        ? {
            state: VALU_ID_ROW.TAKING_LONGER,
            title: 'Your Valu ID is taking longer',
            line: 'No action needed.',
            fqn: id.fqn,
            sheet: {title: 'Taking longer than usual', body: `${startedText(id.claimedAt, now)}We keep trying. You can close the app.`},
          }
        : {
            state: VALU_ID_ROW.REGISTERING,
            title: 'Making your Valu ID',
            line: 'Usually about 5 minutes.',
            fqn: id.fqn,
            sheet: {title: 'Making your Valu ID', body: `${startedText(id.claimedAt, now)}It usually takes about 5 minutes. You can close the app.`},
          };
    }
    case 'registered':
      return id.seen
        ? null
        : {
            state: VALU_ID_ROW.READY,
            title: 'Your Valu ID is ready',
            line: id.fqn,
            fqn: id.fqn,
            sheet: {title: 'Your Valu ID is ready', body: 'It now shows on your profile.', primary: {label: 'Done', action: 'done'}},
          };
    case 'failed':
      return {
        state: VALU_ID_ROW.FAILED,
        title: 'Your Valu ID was not made',
        line: 'Something went wrong.',
        fqn: id.fqn,
        sheet: {
          title: 'Your Valu ID was not made',
          body: 'Something went wrong. Choose another Valu ID. It is free.',
          primary: {label: 'Choose another Valu ID', action: 'choose'},
        },
      };
    default:
      return null;
  }
};

// The screen reader text of the row: one element, the title and the status line.
export const valuIdRowLabel = row => (row ? `${row.title}, ${row.line}` : '');
