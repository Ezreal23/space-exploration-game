// BootFlight: the entry point. Reads ?shot= and ?seed=, builds the mission,
// and runs the fixed-step loop. In shot mode the mission is staged once and
// frozen: after two identical paints window.__shotReady is set, which is
// the capture tool's signal. In play mode the loop reads the pilot's input
// every tick, pauses when the tab hides, and never catches up lost time.

const SHOT_SEED_PARAM = 'seed';

function readQuery() {
  const params = new URLSearchParams(window.location.search);
  const seedRaw = params.get(SHOT_SEED_PARAM);
  const seed = seedRaw === null || seedRaw === '' || Number.isNaN(Number(seedRaw))
    ? DEFAULT_SEED
    : Number(seedRaw) >>> 0;
  return { shot: params.get('shot'), seed };
}

function bootFlight() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('status');
  const query = readQuery();
  const synth = createSynth();
  const input = createPilotInput(canvas);

  let mission = createMission(query.seed);
  mission.muted = false;
  // Losing the window pauses the run and drops held controls, so the clock
  // never runs while the pilot cannot steer.
  input.onBlur = () => {
    if (mission.phase === 'playing') {
      pauseMission(mission);
      setStatus('Paused — the window lost focus.');
    }
    input.scanQueued = false;
    input.dockQueued = false;
    input.actions.length = 0;
  };
  let frozen = false;
  let paints = 0;
  let lastPaintKey = '';

  // Only a named scene freezes; a mistyped ?shot= opens interactive play.
  const KNOWN_SHOTS = ['start', 'play', 'scan', 'end'];
  if (query.shot !== null && KNOWN_SHOTS.indexOf(query.shot) !== -1) {
    const staged = stageShot(query.shot, mission);
    frozen = true;
    if (staged.screen === 'briefing') mission.phase = 'briefing';
    if (staged.screen === 'docked') mission.phase = 'docked';
  }

  function setStatus(text) {
    if (status !== null) status.textContent = text;
  }

  function handleActions() {
    const actions = drainActions(input);
    for (let i = 0; i < actions.length; i += 1) {
      const action = actions[i];
      // Any other input cancels an armed recall.
      if (action !== 'recall' && action !== 'mute') mission.recallArmed = false;
      if ((action === 'launch' || action === 'enter') && mission.phase === 'briefing') {
        ensureAudio(synth);
        launchMission(mission);
        setStatus('Launched. Fly to a site and scan it.');
      } else if (action === 'enter' && mission.phase === 'playing') {
        input.dockQueued = true;
      } else if (action === 'scan' && mission.phase === 'playing') {
        ensureAudio(synth);
        input.scanQueued = true;
      } else if (action === 'dock' && mission.phase === 'playing') {
        input.dockQueued = true;
      } else if (action === 'pause') {
        if (mission.phase === 'playing') {
          pauseMission(mission);
          setStatus('Paused.');
        } else if (mission.phase === 'paused') {
          resumeMission(mission);
          setStatus('Resumed.');
        }
      } else if (action === 'mute') {
        mission.muted = !mission.muted;
        setMuted(synth, mission.muted);
      } else if (action === 'cycle' && mission.phase === 'playing') {
        cycleTarget(mission);
      } else if (action === 'retry') {
        mission = missionReset(mission);
        setStatus('New attempt on the same chart.');
      } else if (action === 'newchart') {
        mission = nextSeedMission(mission);
        setStatus('A new chart, seed ' + mission.seed + '.');
      } else if (action === 'recall' && mission.phase === 'playing') {
        // Two steps: the first click arms it, the second ends the run.
        if (!mission.recallArmed) {
          armRecall(mission);
          setStatus('Distress recall armed — click again to abandon the run.');
        } else {
          mission.recallArmed = false;
          recallMission(mission);
          synthDocking(synth, mission);
          setStatus('Distress recall confirmed.');
        }
      } else if (action.indexOf('click:') === 0 && mission.phase === 'playing') {
        clickFlight(input, mission, action.slice(6));
      }
    }
  }

  function clickFlight(input, mission, coords) {
    const parts = coords.split(',');
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (x < 0 || x >= FLIGHT_W || y < 0 || y > FLIGHT_H || !VIEW.ready) return;
    // Latch Quay is a contact too: clicking it plots the return trip.
    const qp = worldToScreen(QUAY.x, QUAY.y);
    if (Math.hypot(qp.x - x, qp.y - y) <= QUAY.radius * VIEW.scale + 10) {
      mission.selectedId = 'quay';
      return;
    }
    // A chart contact under the click becomes the target.
    for (let i = 0; i < mission.system.sites.length; i += 1) {
      const site = mission.system.sites[i];
      if (!site.revealed) continue;
      const p = worldToScreen(site.x, site.y);
      if (Math.hypot(p.x - x, p.y - y) <= site.radius * VIEW.scale + 10) {
        mission.selectedId = site.id;
        return;
      }
    }
  }

  function paint() {
    drawFlightChart(ctx, mission);
    drawCockpit(ctx, mission);
    const key = mission.tick + ':' + mission.phase + ':' + mission.points + ':' + Math.round(mission.fuel.now);
    if (key === lastPaintKey) paints += 1;
    else {
      paints = 0;
      lastPaintKey = key;
    }
    if (frozen && paints >= 2) window.__shotReady = true;
  }

  let last = 0;
  let accumulator = 0;
  function frame(now) {
    window.requestAnimationFrame(frame);
    if (frozen) {
      paint();
      return;
    }
    if (last === 0) last = now;
    const elapsed = Math.min(100, now - last);
    last = now;
    if (document.hidden) {
      if (mission.phase === 'playing') pauseMission(mission);
      paint();
      return;
    }
    handleActions();
    disarmRecallIfStale(mission);
    if (mission.phase === 'playing') {
      accumulator += elapsed;
      let steps = 0;
      while (accumulator >= STEP * 1000 && steps < 5) {
        const cmd = readCommand(input, mission);
        const wasDocked = mission.phase === 'docked';
        stepMission(mission, cmd);
        if (mission.scan.mode === 'resolved' && mission.scan.resolvedTick === mission.tick) {
          const site = siteById(mission.system, mission.scan.siteId);
          if (site !== null) synthNote(synth, site.pitch, 0.6, 'triangle');
        }
        if (mission.phase === 'docked' && !wasDocked) synthDocking(synth, mission);
        accumulator -= STEP * 1000;
        steps += 1;
      }
      if (steps === 5) accumulator = 0;
      synthThrust(synth, mission.thrusting);
    } else {
      accumulator = 0;
      synthThrust(synth, false);
    }
    paint();
  }

  // The status line announces the mission for screen readers.
  setStatus('Starfall Drift. Press Enter to launch the survey cutter.');
  window.requestAnimationFrame(frame);
}

window.addEventListener('DOMContentLoaded', bootFlight);
