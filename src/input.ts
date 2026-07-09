// Keyboard input.
//
// We keep a small "intent" state: which direction the player is currently
// asking for, and which action keys are down. The game polls these each tick.

export type Direction = 'up' | 'down' | 'left' | 'right' | null;

export interface InputState {
  desired: Direction;
  sonar: boolean;
  sonarPressed: boolean; // edge-triggered
  ink: boolean;
  inkPressed: boolean; // edge-triggered
  pause: boolean;
  pausePressed: boolean;
  menuUp: boolean;
  menuUpPressed: boolean;
  menuDown: boolean;
  menuDownPressed: boolean;
  confirm: boolean;
  confirmPressed: boolean;
  back: boolean;
  backPressed: boolean;
}

export function createInputState(): InputState {
  return {
    desired: null,
    sonar: false,
    sonarPressed: false,
    ink: false,
    inkPressed: false,
    pause: false,
    pausePressed: false,
    menuUp: false,
    menuUpPressed: false,
    menuDown: false,
    menuDownPressed: false,
    confirm: false,
    confirmPressed: false,
    back: false,
    backPressed: false,
  };
}

export function attachInput(
  state: InputState,
  target: Window | HTMLElement = window,
): () => void {
  const isTextField = (t: EventTarget | null) => {
    if (!(t instanceof HTMLElement)) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (isTextField(e.target)) return;
    if (e.repeat) return;
    const k = e.key;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      state.desired = 'up';
      state.menuUp = true;
      state.menuUpPressed = true;
      e.preventDefault();
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      state.desired = 'down';
      state.menuDown = true;
      state.menuDownPressed = true;
      e.preventDefault();
    } else if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      state.desired = 'left';
      e.preventDefault();
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      state.desired = 'right';
      e.preventDefault();
    } else if (k === ' ' || k === 'Spacebar') {
      state.sonar = true;
      state.sonarPressed = true;
      state.confirm = true;
      state.confirmPressed = true;
      e.preventDefault();
    } else if (k === 'Shift') {
      state.ink = true;
      state.inkPressed = true;
      e.preventDefault();
    } else if (k === 'Enter') {
      state.confirm = true;
      state.confirmPressed = true;
      e.preventDefault();
    } else if (k === 'Escape' || k === 'p' || k === 'P') {
      state.pause = true;
      state.pausePressed = true;
      state.back = true;
      state.backPressed = true;
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (isTextField(e.target)) return;
    const k = e.key;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      // desired direction only resets on key up if it's still this one
      if (state.desired === 'up') state.desired = null;
      state.menuUp = false;
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      if (state.desired === 'down') state.desired = null;
      state.menuDown = false;
    } else if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      if (state.desired === 'left') state.desired = null;
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      if (state.desired === 'right') state.desired = null;
    } else if (k === ' ' || k === 'Spacebar') {
      state.sonar = false;
      state.confirm = false;
    } else if (k === 'Shift') {
      state.ink = false;
    } else if (k === 'Enter') {
      state.confirm = false;
    } else if (k === 'Escape' || k === 'p' || k === 'P') {
      state.pause = false;
      state.back = false;
    }
  };

  // Also: on blur, drop all keys to avoid stuck input.
  const onBlur = () => {
    state.desired = null;
    state.sonar = false;
    state.ink = false;
    state.pause = false;
    state.menuUp = false;
    state.menuDown = false;
    state.confirm = false;
    state.back = false;
  };

  target.addEventListener('keydown', onKeyDown as EventListener);
  target.addEventListener('keyup', onKeyUp as EventListener);
  target.addEventListener('blur', onBlur as EventListener);

  return () => {
    target.removeEventListener('keydown', onKeyDown as EventListener);
    target.removeEventListener('keyup', onKeyUp as EventListener);
    target.removeEventListener('blur', onBlur as EventListener);
  };
}

// Call once per tick to clear edge-triggered flags.
export function endTick(state: InputState): void {
  state.sonarPressed = false;
  state.inkPressed = false;
  state.pausePressed = false;
  state.menuUpPressed = false;
  state.menuDownPressed = false;
  state.confirmPressed = false;
  state.backPressed = false;
}
