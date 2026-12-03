// TEMPORARY (branch claude/unlock-stall): step timing for the unlock stall
// diagnosis. Logs only a step name and the elapsed time since the start of
// the unlock. Never pass a password, seed, key, address or account name.
let unlockStepStart = 0;

export const logUnlockStep = (step, restart = false) => {
  if (restart || unlockStepStart === 0) unlockStepStart = Date.now();
  console.log(`UNLOCK_STEP ${step} +${Date.now() - unlockStepStart}ms`);
};
