(() => {
      "use strict";

      const canvas = document.getElementById("game");
      const ctx = canvas.getContext("2d");
      const W = 1280;
      const H = 720;
      const TAU = Math.PI * 2;
      const zones = { left: 320, center: 960 };
      const PRISM_COLORS = {
        BULLSEYE: ["rgba(68, 208, 178, .62)", "rgba(108, 237, 199, .17)"],
        DIOPTRIC: ["rgba(91, 187, 221, .57)", "rgba(120, 226, 238, .16)"],
        CATADIOPTRIC: ["rgba(154, 189, 128, .59)", "rgba(217, 232, 153, .15)"]
      };
      const GEAR_LAYOUT = [
        [395, 288, 19, 1], [478, 288, 14, -1], [395, 432, 19, -1],
        [478, 432, 14, 1], [558, 309, 13, 1], [558, 411, 13, -1],
        [723, 401, 16, -1], [723, 319, 16, 1], [827, 424, 18, 1],
        [827, 296, 18, -1], [910, 389, 12, 1], [910, 331, 12, -1]
      ];
      const TARGET_BUFFER_CENTERS = [75, 205];
      const SOCKET_CENTERS = [295, 425];
      const pathScratch = {
        track: { x: 0, y: 0 },
        first: { x: 0, y: 0 },
        second: { x: 0, y: 0 }
      };
      const backdropCanvas = document.createElement("canvas");
      backdropCanvas.width = W;
      backdropCanvas.height = H;
      const backdropContext = backdropCanvas.getContext("2d");
      const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
      const lerp = (a, b, t) => a + (b - a) * t;
      const rand = (min, max) => min + Math.random() * (max - min);

      const gameState = { MENU: "MENU", PLAYING: "PLAYING", PAUSED: "PAUSED", HELP: "HELP", GAMEOVER: "GAMEOVER", WATCH_COMPLETE: "WATCH_COMPLETE" };
      const difficultySpecs = {
        CALM: { label: "CALM", spawnMultiplier: 1.18, speedMultiplier: .88, matchChanceOffset: .08, startingIntegrity: 100 },
        STANDARD: { label: "STANDARD", spawnMultiplier: 1, speedMultiplier: 1, matchChanceOffset: 0, startingIntegrity: 100 },
        STORM: { label: "STORM", spawnMultiplier: .84, speedMultiplier: 1.12, matchChanceOffset: -.08, startingIntegrity: 85 }
      };
      const achievementLabels = {
        firstLight: "FIRST LIGHT",
        steadyHand: "STEADY HAND",
        fullWatch: "FULL WATCH",
        clearSkies: "CLEAR SKIES",
        stormRunner: "STORM RUNNER"
      };
      const savedPreferences = (() => {
        try {
          const preferences = JSON.parse(localStorage.getItem("brass-beam-preferences") || "{}");
          return {
            difficulty: Object.prototype.hasOwnProperty.call(difficultySpecs, preferences.difficulty) ? preferences.difficulty : "STANDARD",
            muted: preferences.muted === true,
            highContrast: preferences.highContrast === true,
            reducedMotion: preferences.reducedMotion === true
          };
        } catch (error) {
          console.warn("Game preferences are unavailable.", error);
          return { difficulty: "STANDARD", muted: false, highContrast: false, reducedMotion: false };
        }
      })();
      const careerRecords = (() => {
        try {
          const records = JSON.parse(localStorage.getItem("brass-beam-career") || "{}");
          return {
            lifetimeGuided: Number.isFinite(records.lifetimeGuided) && records.lifetimeGuided > 0 ? records.lifetimeGuided : 0,
            watchesCompleted: Number.isFinite(records.watchesCompleted) && records.watchesCompleted > 0 ? records.watchesCompleted : 0,
            badges: Array.isArray(records.badges) ? records.badges.filter(badge => Object.prototype.hasOwnProperty.call(achievementLabels, badge)) : []
          };
        } catch (error) {
          console.warn("Career records are unavailable.", error);
          return { lifetimeGuided: 0, watchesCompleted: 0, badges: [] };
        }
      })();
      const waveSpecs = [
        { name: "Calm Dusk", spawnInterval: 3.2, lowerRatio: .86, speedMultiplier: 1, fogAmplitude: .14, matchChance: .9 },
        { name: "Cross-Currents", spawnInterval: 2.8, lowerRatio: .81, speedMultiplier: 1.04, fogAmplitude: .21, matchChance: .86 },
        { name: "Refraction Squall", spawnInterval: 2.4, lowerRatio: .76, speedMultiplier: 1.08, fogAmplitude: .29, matchChance: .82 },
        { name: "Gale Force Optics", spawnInterval: 2.05, lowerRatio: .71, speedMultiplier: 1.13, fogAmplitude: .37, matchChance: .78 },
        { name: "Midnight Tempest", spawnInterval: 1.8, lowerRatio: .66, speedMultiplier: 1.18, fogAmplitude: .44, matchChance: .74 }
      ];
      const SHIPS_PER_WAVE = 5;
      const TOTAL_SHIPS = waveSpecs.length * SHIPS_PER_WAVE;
      const savedHighScore = (() => {
        try {
          return Number(localStorage.getItem("brass-beam-high-score")) || 0;
        } catch (error) {
          console.warn("High score storage is unavailable.", error);
          return 0;
        }
      })();
      const difficultyHighScores = (() => {
        let storedScores = {};
        try {
          storedScores = JSON.parse(localStorage.getItem("brass-beam-difficulty-high-scores") || "{}");
        } catch (error) {
          console.warn("Difficulty high scores are unavailable.", error);
        }
        const scores = {};
        for (const difficulty of Object.keys(difficultySpecs)) {
          const value = storedScores && storedScores[difficulty];
          scores[difficulty] = Number.isFinite(value) && value > 0 ? value : 0;
        }
        return scores;
      })();
      const state = {
        mode: gameState.MENU,
        coilResistance: 42,
        targetResistance: 42,
        lastTickResistance: 42,
        voltage: 120,
        amperage: 120 / 42,
        conveyorSpeed: 0,
        beamIntensity: 0,
        fogDensity: 0.52,
        score: 0,
        highScore: savedHighScore,
        integrity: 100,
        peakAmperage: 0,
        deliveries: 0,
        collisionsAvoided: 0,
        combo: 0,
        bestCombo: 0,
        comboBonus: 0,
        navigationPoints: 0,
        flareTimer: 0,
        flareCooldown: 0,
        repairCooldown: 0,
        integrityWarningCooldown: 0,
        difficulty: savedPreferences.difficulty,
        highContrast: savedPreferences.highContrast,
        reducedMotion: savedPreferences.reducedMotion,
        badgesThisRun: [],
        runRecorded: false,
        previousMode: gameState.MENU,
        nextPrismId: 1,
        filamentTemp: 22,
        breakerTimer: 0,
        gearAngle: 0,
        elapsed: 0,
        spawnTimer: 1,
        wave: 1,
        bellTimer: 45,
        diverter: 0,
        lowerClutchTimer: 0,
        clutchCooldown: 0,
        shakeTimer: 0,
        shakeMagnitude: 0,
        visualTime: 0,
        steamTimer: 0,
        foghornWave: 0,
        message: "",
        messageTimer: 0
      };

      const prisms = [];
      const shards = [];
      const steamPuffs = [];
      const dustMotes = Array.from({ length: 36 }, () => ({
        x: rand(390, 1080), y: rand(290, 430), phase: rand(0, TAU), speed: rand(5, 16), size: rand(.6, 1.6)
      }));
      const avoidedPairs = new Set();
      const prismKinds = ["BULLSEYE", "DIOPTRIC", "CATADIOPTRIC"];
      const targetQueue = [];
      const fogBuffers = [];
      const targetBuffer = document.createElement("canvas");
      targetBuffer.width = 240;
      targetBuffer.height = 250;
      const targetBufferCtx = targetBuffer.getContext("2d");
      let pointerDown = false;
      let draggingDial = false;
      let lastTime = 0;
      let animationFrame = 0;
      let dpr = 1;
      let cssScale = 1;

      function resizeCanvas() {
        const rect = canvas.getBoundingClientRect();
        cssScale = rect.width / W;
        dpr = Math.max(1, window.devicePixelRatio || 1);
        const pixelWidth = Math.round(W * dpr);
        const pixelHeight = Math.round(H * dpr);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      function makeFogBuffer(seed) {
        const cloud = document.createElement("canvas");
        cloud.width = 480;
        cloud.height = 220;
        const cloudCtx = cloud.getContext("2d");
        let value = seed;
        const random = () => {
          value = (value * 1664525 + 1013904223) >>> 0;
          return value / 4294967296;
        };
        for (let i = 0; i < 38; i++) {
          const x = random() * cloud.width;
          const y = random() * cloud.height;
          const radius = 18 + random() * 65;
          const gradient = cloudCtx.createRadialGradient(x, y, 0, x, y, radius);
          gradient.addColorStop(0, "rgba(186, 212, 204, .22)");
          gradient.addColorStop(.55, "rgba(150, 184, 181, .09)");
          gradient.addColorStop(1, "rgba(137, 171, 174, 0)");
          cloudCtx.fillStyle = gradient;
          cloudCtx.beginPath();
          cloudCtx.arc(x, y, radius, 0, TAU);
          cloudCtx.fill();
        }
        return cloud;
      }

      for (let i = 0; i < 3; i++) fogBuffers.push(makeFogBuffer(704 + i * 819));

      const audioEngine = (() => {
        let audioContext = null;
        let masterGain = null;
        let humOscillator = null;
        let humGain = null;
        let gearOscillator = null;
        let gearGain = null;
        let noiseBuffer = null;
        let lastUpdate = 0;
        let muted = savedPreferences.muted;

        function unlock() {
          if (!audioContext) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            audioContext = new AudioContextClass();
            masterGain = audioContext.createGain();
            masterGain.gain.value = muted ? 0 : .42;
            masterGain.connect(audioContext.destination);

            humOscillator = audioContext.createOscillator();
            humOscillator.type = "sine";
            humGain = audioContext.createGain();
            humGain.gain.value = 0;
            humOscillator.connect(humGain);
            humGain.connect(masterGain);
            humOscillator.start();

            gearOscillator = audioContext.createOscillator();
            gearOscillator.type = "sawtooth";
            gearGain = audioContext.createGain();
            gearGain.gain.value = 0;
            gearOscillator.connect(gearGain);
            gearGain.connect(masterGain);
            gearOscillator.start();

            noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate * .55, audioContext.sampleRate);
            const noise = noiseBuffer.getChannelData(0);
            for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
          }
          if (audioContext.state === "suspended") {
            audioContext.resume().catch(error => console.warn("Audio could not resume.", error));
          }
        }

        function tone(frequency, type, duration, volume, endFrequency = frequency) {
          if (!audioContext || muted) return;
          const oscillator = audioContext.createOscillator();
          const gain = audioContext.createGain();
          const now = audioContext.currentTime;
          oscillator.type = type;
          oscillator.frequency.setValueAtTime(frequency, now);
          oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);
          gain.gain.setValueAtTime(.0001, now);
          gain.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), now + .012);
          gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
          oscillator.connect(gain);
          gain.connect(masterGain);
          oscillator.start(now);
          oscillator.stop(now + duration + .02);
          oscillator.onended = () => {
            oscillator.disconnect();
            gain.disconnect();
          };
        }

        function chime() {
          tone(880, "sine", .48, .09, 660);
          tone(1320, "triangle", .32, .045, 990);
        }

        function shatter() {
          if (!audioContext || !noiseBuffer || muted) return;
          const source = audioContext.createBufferSource();
          const filter = audioContext.createBiquadFilter();
          const gain = audioContext.createGain();
          const now = audioContext.currentTime;
          source.buffer = noiseBuffer;
          filter.type = "highpass";
          filter.frequency.setValueAtTime(900, now);
          filter.frequency.exponentialRampToValueAtTime(180, now + .38);
          gain.gain.setValueAtTime(.15, now);
          gain.gain.exponentialRampToValueAtTime(.0001, now + .4);
          source.connect(filter);
          filter.connect(gain);
          gain.connect(masterGain);
          source.start(now);
          source.stop(now + .42);
          source.onended = () => {
            source.disconnect();
            filter.disconnect();
            gain.disconnect();
          };
        }

        function foghorn() {
          tone(68, "sine", 2.4, .14, 52);
          tone(103, "triangle", 2.1, .055, 82);
        }

        function buzzer() {
          tone(180, "sawtooth", .85, .09, 125);
          tone(188, "square", .75, .035, 130);
        }

        function bell() {
          tone(660, "sine", 1.15, .12, 642);
          tone(990, "sine", .85, .06, 970);
        }

        return {
          unlock,
          toggleMuted() {
            muted = !muted;
            if (masterGain && audioContext) {
              masterGain.gain.setTargetAtTime(muted ? 0 : .42, audioContext.currentTime, .04);
            }
            return muted;
          },
          isMuted() { return muted; },
          tick() { tone(1450, "square", .035, .025, 980); },
          chime,
          shatter,
          foghorn,
          buzzer,
          bell,
          update(amperage, speed, running) {
            if (!audioContext) return;
            const now = audioContext.currentTime;
            if (now - lastUpdate < .09) return;
            lastUpdate = now;
            const activity = running ? 1 : 0;
            humOscillator.frequency.setTargetAtTime(38 + amperage * 5.2, now, .08);
            humGain.gain.setTargetAtTime(activity ? .008 + clamp(amperage / 18, 0, 1) * .035 : .0001, now, .12);
            gearOscillator.frequency.setTargetAtTime(38 + speed * 76, now, .08);
            gearGain.gain.setTargetAtTime(activity ? .003 + speed * .012 : .0001, now, .12);
          }
        };
      })();

      const pathPoints = {
        upper: [
          { x: 350, y: 288 }, { x: 470, y: 288 }, { x: 535, y: 288 },
          { x: 640, y: 360 }, { x: 755, y: 424 }, { x: 835, y: 424 }, { x: 1100, y: 295 }
        ],
        lower: [
          { x: 350, y: 432 }, { x: 470, y: 432 }, { x: 535, y: 432 },
          { x: 640, y: 360 }, { x: 755, y: 296 }, { x: 835, y: 296 }, { x: 1100, y: 425 }
        ]
      };

      function pointOnPath(track, progress, result) {
        const points = pathPoints[track];
        const scaled = clamp(progress, 0, 1) * (points.length - 1);
        const segment = Math.min(points.length - 2, Math.floor(scaled));
        const t = scaled - segment;
        const a = points[Math.max(0, segment - 1)];
        const b = points[segment];
        const c = points[segment + 1];
        const d = points[Math.min(points.length - 1, segment + 2)];
        const t2 = t * t;
        const t3 = t2 * t;
        result.x = .5 * ((2 * b.x) + (-a.x + c.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (-a.x + 3 * b.x - 3 * c.x + d.x) * t3);
        result.y = .5 * ((2 * b.y) + (-a.y + c.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (-a.y + 3 * b.y - 3 * c.y + d.y) * t3);
        return result;
      }

      function spawnPrism() {
        const track = Math.random() < .5 ? "upper" : "lower";
        const target = targetQueue[0];
        let kind = randomPrismKind();
        const matchChance = clamp(waveSpecs[state.wave - 1].matchChance + difficultySpecs[state.difficulty].matchChanceOffset, .4, .98);
        if (target && Math.random() < matchChance) {
          kind = target;
        } else if (target && kind === target) {
          kind = prismKinds[(prismKinds.indexOf(target) + 1 + Math.floor(Math.random() * 2)) % prismKinds.length];
        }
        prisms.push({
          id: state.nextPrismId++,
          track,
          kind,
          progress: 0,
          rotation: rand(-.08, .08),
          radius: 17,
          sample: { x: 0, y: 0 }
        });
      }

      function randomPrismKind() {
        return prismKinds[Math.floor(Math.random() * prismKinds.length)];
      }

      function resetTargetQueue() {
        targetQueue.length = 0;
        for (let i = 0; i < 3; i++) targetQueue.push(randomPrismKind());
      }

      function setMessage(text, duration) {
        state.message = text;
        state.messageTimer = duration;
      }

      function savePreferences() {
        try {
          localStorage.setItem("brass-beam-preferences", JSON.stringify({
            difficulty: state.difficulty,
            muted: audioEngine.isMuted(),
            highContrast: state.highContrast,
            reducedMotion: state.reducedMotion
          }));
        } catch (error) {
          console.warn("Game preferences could not be saved.", error);
        }
      }

      function applyDisplayPreferences() {
        document.documentElement.classList.toggle("high-contrast", state.highContrast);
        document.documentElement.classList.toggle("reduced-motion", state.reducedMotion);
      }

      function toggleSound() {
        const muted = audioEngine.toggleMuted();
        savePreferences();
        setMessage(muted ? "SOUND MUTED" : "SOUND RESTORED", 1.4);
      }

      function toggleHighContrast() {
        state.highContrast = !state.highContrast;
        applyDisplayPreferences();
        savePreferences();
        setMessage(state.highContrast ? "HIGH CONTRAST ENABLED" : "HIGH CONTRAST DISABLED", 1.4);
      }

      function toggleReducedMotion() {
        state.reducedMotion = !state.reducedMotion;
        applyDisplayPreferences();
        savePreferences();
        setMessage(state.reducedMotion ? "REDUCED MOTION ENABLED" : "REDUCED MOTION DISABLED", 1.4);
      }

      function openHelp() {
        if (state.mode === gameState.HELP) {
          state.mode = state.previousMode;
          return;
        }
        state.previousMode = state.mode === gameState.PLAYING ? gameState.PAUSED : state.mode;
        state.mode = gameState.HELP;
      }

      function saveHighScore() {
        state.highScore = Math.max(state.highScore, state.score);
        try {
          localStorage.setItem("brass-beam-high-score", String(state.highScore));
        } catch (error) {
          console.warn("High score could not be saved.", error);
        }
        difficultyHighScores[state.difficulty] = Math.max(difficultyHighScores[state.difficulty], state.score);
        try {
          localStorage.setItem("brass-beam-difficulty-high-scores", JSON.stringify(difficultyHighScores));
        } catch (error) {
          console.warn("Difficulty high scores could not be saved.", error);
        }
        if (state.runRecorded) return;

        const earned = new Set(careerRecords.badges);
        const previousBadges = new Set(earned);
        if (state.score > 0) earned.add("firstLight");
        if (state.bestCombo >= 5) earned.add("steadyHand");
        if (state.mode === gameState.WATCH_COMPLETE) earned.add("fullWatch");
        if (state.mode === gameState.WATCH_COMPLETE && state.score === state.deliveries) earned.add("clearSkies");
        if (state.mode === gameState.WATCH_COMPLETE && state.difficulty === "STORM") earned.add("stormRunner");
        state.badgesThisRun = Array.from(earned).filter(badge => !previousBadges.has(badge));
        careerRecords.lifetimeGuided += state.score;
        if (state.mode === gameState.WATCH_COMPLETE) careerRecords.watchesCompleted += 1;
        careerRecords.badges = Array.from(earned);
        state.runRecorded = true;
        try {
          localStorage.setItem("brass-beam-career", JSON.stringify(careerRecords));
        } catch (error) {
          console.warn("Career records could not be saved.", error);
        }
      }

      function activateClutch() {
        if (state.mode !== gameState.PLAYING || state.lowerClutchTimer > 0 || state.clutchCooldown > 0) return;
        state.lowerClutchTimer = 1.5;
        state.clutchCooldown = 5;
        audioEngine.tick();
        setMessage("LOWER TRACK CLUTCH  /  1.5s", 1.5);
      }

      function activateFlare() {
        if (state.mode !== gameState.PLAYING) return;
        if (state.flareCooldown > 0) {
          setMessage(`SIGNAL FLARE RECHARGING  /  ${Math.ceil(state.flareCooldown)}s`, 1.4);
          return;
        }
        state.flareTimer = 5;
        state.flareCooldown = 25;
        audioEngine.foghorn();
        setMessage("SIGNAL FLARE  /  FOG CLEARED", 1.6);
      }

      function activateRepair() {
        if (state.mode !== gameState.PLAYING) return;
        if (state.integrity >= 100) {
          setMessage("LENS INTEGRITY ALREADY FULL", 1.4);
          return;
        }
        if (state.repairCooldown > 0) {
          setMessage(`REPAIR CREW RECHARGING  /  ${Math.ceil(state.repairCooldown)}s`, 1.4);
          return;
        }
        state.integrity = Math.min(100, state.integrity + 18);
        state.repairCooldown = 30;
        audioEngine.chime();
        setMessage("LENS REPAIRED  /  +18 INTEGRITY", 1.6);
      }

      function spawnShards(x, y, count = 28) {
        for (let i = 0; i < count; i++) {
          const angle = rand(0, TAU);
          const speed = rand(45, 205);
          shards.push({
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - rand(25, 115),
            rotation: rand(0, TAU),
            spin: rand(-9, 9),
            size: rand(4, 10),
            alpha: 1
          });
        }
        state.shakeTimer = .26;
        state.shakeMagnitude = 5;
        audioEngine.shatter();
      }

      function shatterPrisms(first, second, message) {
        const point = pointOnPath(first.track, first.progress, first.sample);
        const other = second ? pointOnPath(second.track, second.progress, second.sample) : point;
        spawnShards((point.x + other.x) / 2, (point.y + other.y) / 2, second ? 36 : 28);
        state.integrity = Math.max(0, state.integrity - (second ? 14 : 10));
        state.combo = 0;
        setMessage(message, 1.4);
      }

      function obbOverlap(first, second) {
        const firstPoint = pointOnPath(first.track, first.progress, first.sample);
        const secondPoint = pointOnPath(second.track, second.progress, second.sample);
        const dx = secondPoint.x - firstPoint.x;
        const dy = secondPoint.y - firstPoint.y;
        const radius = first.radius + second.radius;
        if (dx * dx + dy * dy > radius * radius) return false;

        const axes = [
          { x: Math.cos(first.rotation), y: Math.sin(first.rotation) },
          { x: -Math.sin(first.rotation), y: Math.cos(first.rotation) },
          { x: Math.cos(second.rotation), y: Math.sin(second.rotation) },
          { x: -Math.sin(second.rotation), y: Math.cos(second.rotation) }
        ];
        const halfWidth = prism => prism.radius * .8;
        const halfHeight = prism => prism.radius;
        for (const axis of axes) {
          const centerDistance = Math.abs(dx * axis.x + dy * axis.y);
          const firstRadius =
            halfWidth(first) * Math.abs(Math.cos(first.rotation) * axis.x + Math.sin(first.rotation) * axis.y) +
            halfHeight(first) * Math.abs(-Math.sin(first.rotation) * axis.x + Math.cos(first.rotation) * axis.y);
          const secondRadius =
            halfWidth(second) * Math.abs(Math.cos(second.rotation) * axis.x + Math.sin(second.rotation) * axis.y) +
            halfHeight(second) * Math.abs(-Math.sin(second.rotation) * axis.x + Math.cos(second.rotation) * axis.y);
          if (centerDistance > firstRadius + secondRadius) return false;
        }
        return true;
      }

      function startGame() {
        state.mode = gameState.PLAYING;
        state.coilResistance = 42;
        state.targetResistance = 42;
        state.lastTickResistance = 42;
        state.amperage = 120 / state.coilResistance;
        state.conveyorSpeed = 0;
        state.beamIntensity = 0;
        state.fogDensity = .52;
        state.score = 0;
        state.deliveries = 0;
        state.peakAmperage = 0;
        state.collisionsAvoided = 0;
        state.combo = 0;
        state.bestCombo = 0;
        state.comboBonus = 0;
        state.navigationPoints = 0;
        state.flareTimer = 0;
        state.flareCooldown = 0;
        state.repairCooldown = 0;
        state.integrityWarningCooldown = 0;
        state.badgesThisRun = [];
        state.runRecorded = false;
        state.nextPrismId = 1;
        state.integrity = difficultySpecs[state.difficulty].startingIntegrity;
        state.filamentTemp = 22;
        state.breakerTimer = 0;
        state.gearAngle = 0;
        state.elapsed = 0;
        state.spawnTimer = .8;
        state.wave = 1;
        state.bellTimer = 45;
        state.foghornWave = 1;
        state.diverter = 0;
        state.lowerClutchTimer = 0;
        state.clutchCooldown = 0;
        state.shakeTimer = 0;
        state.steamTimer = 0;
        shards.length = 0;
        steamPuffs.length = 0;
        avoidedPairs.clear();
        resetTargetQueue();
        state.message = "";
        state.messageTimer = 0;
        prisms.length = 0;
        audioEngine.unlock();
        spawnPrism();
      }

      function update(dt) {
        state.visualTime += dt * (state.reducedMotion ? .2 : 1);
        for (const mote of dustMotes) {
          mote.x += mote.speed * dt;
          mote.y += Math.sin(state.visualTime * .7 + mote.phase) * dt * 3;
          if (mote.x > 1125) mote.x = 390;
        }
        if (state.mode !== gameState.PLAYING) {
          audioEngine.update(0, 0, false);
          return;
        }
        state.elapsed += dt;
        const waveSpec = waveSpecs[state.wave - 1];
        state.flareTimer = Math.max(0, state.flareTimer - dt);
        state.flareCooldown = Math.max(0, state.flareCooldown - dt);
        state.repairCooldown = Math.max(0, state.repairCooldown - dt);
        state.integrityWarningCooldown = Math.max(0, state.integrityWarningCooldown - dt);
        const naturalFog = clamp(.52 + waveSpec.fogAmplitude * Math.sin(state.elapsed * .19) + .1 * Math.sin(state.elapsed * .51 + .8), .18, .94);
        state.fogDensity = state.flareTimer > 0 ? Math.max(.08, naturalFog * .35) : naturalFog;
        state.lowerClutchTimer = Math.max(0, state.lowerClutchTimer - dt);
        state.clutchCooldown = Math.max(0, state.clutchCooldown - dt);
        state.shakeTimer = Math.max(0, state.shakeTimer - dt);
        state.bellTimer -= dt;
        if (state.bellTimer <= 0) {
          state.bellTimer += 45;
          audioEngine.bell();
        }
        for (let i = shards.length - 1; i >= 0; i--) {
          const shard = shards[i];
          shard.x += shard.vx * dt;
          shard.y += shard.vy * dt;
          shard.vy += 360 * dt;
          shard.rotation += shard.spin * dt;
          shard.alpha -= dt * .72;
          if (shard.alpha <= 0) shards.splice(i, 1);
        }
        state.targetResistance = clamp(state.targetResistance, 5, 100);
        state.coilResistance = lerp(state.coilResistance, state.targetResistance, 1 - Math.exp(-dt * 8));

        state.amperage = state.breakerTimer > 0 ? 0 : state.voltage / state.coilResistance;
        state.peakAmperage = Math.max(state.peakAmperage, state.amperage);
        state.conveyorSpeed = state.breakerTimer > 0 ? 0 : clamp((.18 + state.amperage / 15) * waveSpec.speedMultiplier * difficultySpecs[state.difficulty].speedMultiplier, .16, 1.35);
        state.beamIntensity = state.breakerTimer > 0 ? 0 : clamp((state.amperage - .8) / 5.2, 0, 1);
        audioEngine.update(state.amperage, state.conveyorSpeed, true);

        if (state.coilResistance < 15) {
          state.filamentTemp += (15 - state.coilResistance) * 1.25 * dt;
        } else {
          state.filamentTemp -= (state.coilResistance - 13) * .095 * dt;
        }
        state.filamentTemp = clamp(state.filamentTemp, 18, 100);
        if (state.filamentTemp >= 100 && state.breakerTimer <= 0) {
          state.breakerTimer = 2;
          state.filamentTemp = 100;
          state.targetResistance = Math.max(state.targetResistance, 28);
          audioEngine.buzzer();
          setMessage("THERMAL BREAKER TRIPPED", 2);
        }
        if (state.breakerTimer > 0) {
          state.breakerTimer = Math.max(0, state.breakerTimer - dt);
          if (state.breakerTimer === 0) {
            state.filamentTemp = Math.min(state.filamentTemp, 68);
            setMessage("BREAKER RESET", 1.2);
          }
        }

        state.steamTimer -= dt;
        if (state.filamentTemp > 75 && state.steamTimer <= 0) {
          steamPuffs.push({
            x: rand(144, 176), y: rand(220, 236),
            vx: rand(-8, 8), vy: rand(-20, -8),
            radius: rand(3, 7), life: 1
          });
          state.steamTimer = .11;
        }
        for (let i = steamPuffs.length - 1; i >= 0; i--) {
          const puff = steamPuffs[i];
          puff.x += puff.vx * dt;
          puff.y += puff.vy * dt;
          puff.radius += dt * 5;
          puff.life -= dt * .55;
          if (puff.life <= 0) steamPuffs.splice(i, 1);
        }

        state.gearAngle += dt * (1.1 + state.conveyorSpeed * 4.2);
        state.spawnTimer -= dt;
        if (state.spawnTimer <= 0) {
          spawnPrism();
          state.spawnTimer = Math.max(.78, waveSpec.spawnInterval * difficultySpecs[state.difficulty].spawnMultiplier -
            Math.floor(state.score / SHIPS_PER_WAVE) * .12) + rand(0, .35);
        }

        const closest = prisms.reduce((near, prism) =>
          Math.abs(prism.progress - .5) < Math.abs((near ? near.progress : 2) - .5) ? prism : near, null);
        state.diverter = closest ? (closest.track === "upper" ? 1 : -1) : 0;

        for (let i = prisms.length - 1; i >= 0; i--) {
          const prism = prisms[i];
          const ratio = prism.track === "upper" ? 1 : waveSpec.lowerRatio;
          const isClutched = prism.track === "lower" && state.lowerClutchTimer > 0;
          if (!isClutched) {
            prism.progress += dt * state.conveyorSpeed * ratio * .12;
            prism.rotation += dt * (prism.track === "upper" ? 1 : -1) * state.conveyorSpeed * .22;
          }
        }

        for (let i = 0; i < prisms.length; i++) {
          const first = prisms[i];
          if (first.progress < .34 || first.progress > .68) continue;
          for (let j = i + 1; j < prisms.length; j++) {
            const second = prisms[j];
            if (second.track === first.track || second.progress < .34 || second.progress > .68) continue;
            const firstPoint = pointOnPath(first.track, first.progress, first.sample);
            const secondPoint = pointOnPath(second.track, second.progress, second.sample);
            const dx = secondPoint.x - firstPoint.x;
            const dy = secondPoint.y - firstPoint.y;
            const distanceSquared = dx * dx + dy * dy;
            const collisionRadius = first.radius + second.radius;
            if (distanceSquared <= (collisionRadius + 10) ** 2 && !obbOverlap(first, second)) {
              const pairId = `${Math.min(first.id, second.id)}:${Math.max(first.id, second.id)}`;
              if (!avoidedPairs.has(pairId)) {
                avoidedPairs.add(pairId);
                state.collisionsAvoided += 1;
              }
            }
            if (obbOverlap(first, second)) {
              shatterPrisms(first, second, "JUNCTION COLLISION  /  LENSES SHATTERED");
              prisms.splice(j, 1);
              prisms.splice(i, 1);
              i--;
              break;
            }
          }
        }

        for (let i = prisms.length - 1; i >= 0; i--) {
          const prism = prisms[i];
          if (prism.progress >= 1) {
            state.deliveries += 1;
            const matched = prism.kind === targetQueue[0];
            if (matched) {
              state.score += 1;
              const watchMilestone = state.score % SHIPS_PER_WAVE === 0;
              if (watchMilestone) state.integrity = Math.min(100, state.integrity + 5);
              state.combo += 1;
              state.bestCombo = Math.max(state.bestCombo, state.combo);
              const comboAward = Math.max(0, state.combo - 2);
              state.comboBonus += comboAward;
              state.navigationPoints += 100 + comboAward * 25;
              state.integrity = Math.min(100, state.integrity + 1.5);
              audioEngine.chime();
              targetQueue.shift();
              targetQueue.push(randomPrismKind());
              if (state.score >= TOTAL_SHIPS) {
                state.mode = gameState.WATCH_COMPLETE;
                saveHighScore();
                setMessage(watchMilestone ? "ALL FIVE WATCHES COMPLETE  /  LENSES +5" : "ALL FIVE WATCHES COMPLETE", 3);
              } else {
                const nextWave = Math.min(waveSpecs.length, Math.floor(state.score / SHIPS_PER_WAVE) + 1);
                if (nextWave !== state.wave) {
                  state.wave = nextWave;
                  state.spawnTimer = Math.min(state.spawnTimer, waveSpecs[state.wave - 1].spawnInterval);
                  if (state.wave >= 3 && state.foghornWave !== state.wave) {
                    audioEngine.foghorn();
                    state.foghornWave = state.wave;
                  }
                  setMessage(`WAVE ${state.wave}  /  ${waveSpecs[state.wave - 1].name.toUpperCase()}  ·  LENSES +5`, 2);
                } else {
                  setMessage(`${prism.kind} ACCEPTED  /  CHAIN x${state.combo}  +${comboAward} BONUS`, 1.2);
                }
              }
            } else {
              state.combo = 0;
              shatterPrisms(prism, null, `${prism.kind} / WRONG SOCKET PROFILE`);
            }
            prisms.splice(i, 1);
          }
        }
        if (state.integrity > 0 && state.integrity <= 25 && state.integrityWarningCooldown <= 0) {
          state.integrityWarningCooldown = 5;
          audioEngine.buzzer();
          setMessage("CRITICAL LENS INTEGRITY  /  REPAIR NOW", 1.8);
        }
        if (state.messageTimer > 0) state.messageTimer = Math.max(0, state.messageTimer - dt);
        if (state.integrity <= 0 && state.mode !== gameState.WATCH_COMPLETE) {
          state.mode = gameState.GAMEOVER;
          saveHighScore();
        }
      }

      function roundedRect(x, y, w, h, r) {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
      }

      function panel(x, y, w, h, fill = "#101d2a") {
        roundedRect(x, y, w, h, 5);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = "rgba(183, 142, 76, .38)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      function text(value, x, y, size = 12, color = "#c5b58f", align = "left", weight = 500) {
        ctx.font = `${weight} ${size}px "Segoe UI", sans-serif`;
        ctx.textAlign = align;
        ctx.textBaseline = "middle";
        ctx.fillStyle = color;
        ctx.fillText(value, x, y);
      }

      function drawGrid() {
        ctx.drawImage(backdropCanvas, 0, 0);
      }

      function buildBackdrop() {
        const backdrop = backdropContext;
        backdrop.fillStyle = "#0a131f";
        backdrop.fillRect(0, 0, W, H);
        for (let x = 20; x < W; x += 24) {
          backdrop.beginPath();
          backdrop.moveTo(x, 0);
          backdrop.lineTo(x, H);
          backdrop.strokeStyle = x % 120 === 20 ? "rgba(103, 148, 157, .08)" : "rgba(103, 148, 157, .027)";
          backdrop.lineWidth = 1;
          backdrop.stroke();
        }
        for (let y = 12; y < H; y += 24) {
          backdrop.beginPath();
          backdrop.moveTo(0, y);
          backdrop.lineTo(W, y);
          backdrop.strokeStyle = y % 120 === 12 ? "rgba(103, 148, 157, .08)" : "rgba(103, 148, 157, .027)";
          backdrop.lineWidth = 1;
          backdrop.stroke();
        }

        const gradient = backdrop.createLinearGradient(0, 0, W, 0);
        gradient.addColorStop(0, "rgba(13, 30, 43, .9)");
        gradient.addColorStop(.5, "rgba(12, 27, 38, .72)");
        gradient.addColorStop(1, "rgba(13, 30, 43, .9)");
        backdrop.fillStyle = gradient;
        backdrop.fillRect(0, 0, W, H);
        backdrop.strokeStyle = "rgba(187, 148, 82, .65)";
        backdrop.lineWidth = 2;
        backdrop.strokeRect(10, 10, W - 20, H - 20);
        backdrop.strokeStyle = "rgba(187, 148, 82, .55)";
        backdrop.lineWidth = 1.5;
        [zones.left, zones.center].forEach(x => {
          backdrop.beginPath();
          backdrop.moveTo(x, 20);
          backdrop.lineTo(x, H - 20);
          backdrop.stroke();
        });

        for (let x = 24; x < W - 20; x += 24) {
          drawRivet(backdrop, x, 20);
          drawRivet(backdrop, x, H - 20);
        }
        for (let y = 44; y < H - 20; y += 24) {
          drawRivet(backdrop, 10, y);
          drawRivet(backdrop, W - 10, y);
        }
      }

      function drawRivet(targetContext, x, y) {
        targetContext.beginPath();
        targetContext.arc(x, y, 2.2, 0, TAU);
        targetContext.fillStyle = "#8b7047";
        targetContext.fill();
        targetContext.beginPath();
        targetContext.arc(x - .5, y - .6, .7, 0, TAU);
        targetContext.fillStyle = "rgba(255, 222, 159, .6)";
        targetContext.fill();
      }

      function drawHeader() {
        text("NORTH ATLANTIC LIGHTHOUSE  /  STATION 07", 34, 31, 8, "#9a906f", "left", 600);
        text("G0922: FRESNEL RHEOSTAT", 34, 58, 16, "#e8d5a5", "left", 700);

        text("SHIPS GUIDED", 352, 32, 8, "#91a4a0", "left", 600);
        text(`${String(state.score).padStart(2, "0")} / ${TOTAL_SHIPS}`, 352, 59, 17, "#e3d0a2", "left", 600);
        text("LENS INTEGRITY", 450, 32, 8, state.integrity <= 25 ? "#ff7359" : "#91a4a0", "left", 600);
        for (let i = 0; i < 3; i++) drawLensIcon(461 + i * 23, 59, clamp(state.integrity / 100 * 3 - (2 - i), 0, 1));

        const waveSpec = waveSpecs[state.wave - 1];
        text(`WAVE ${state.wave} / 5`, 548, 32, 8, "#91a4a0", "left", 600);
        text(waveSpec.name.toUpperCase(), 548, 59, 9, "#dfca96", "left", 700);
        text("MARITIME BELL", 716, 32, 8, "#91a4a0", "left", 600);
        text(formatClock(state.bellTimer), 716, 59, 16, "#d7c292", "left", 600);
        drawFogOscilloscope();
        ctx.strokeStyle = "rgba(173, 136, 74, .28)";
        ctx.beginPath();
        ctx.moveTo(34, 91);
        ctx.lineTo(1246, 91);
        ctx.stroke();
      }

      function formatClock(seconds) {
        const wholeSeconds = Math.max(0, Math.ceil(seconds));
        return `00:${String(wholeSeconds % 60).padStart(2, "0")}`;
      }

      function drawLensIcon(x, y, health) {
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(7, -4);
        ctx.lineTo(7, 4);
        ctx.lineTo(0, 8);
        ctx.lineTo(-7, 4);
        ctx.lineTo(-7, -4);
        ctx.closePath();
        ctx.fillStyle = `rgba(99, 222, 195, ${.1 + health * .48})`;
        ctx.shadowColor = "#6be6ce";
        ctx.shadowBlur = health > .05 ? 8 * health : 0;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = health > .05 ? "#9de9d2" : "#b46d5a";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        if (health < .98) {
          ctx.beginPath();
          ctx.moveTo(health > .2 ? 1 : -2, -7);
          ctx.lineTo(-1, -1);
          ctx.lineTo(3, 1);
          ctx.lineTo(-3, 7);
          ctx.strokeStyle = "#f09a72";
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(-3, -2);
          ctx.lineTo(0, 0);
          ctx.lineTo(3, -3);
          ctx.strokeStyle = "rgba(218, 255, 242, .8)";
          ctx.lineWidth = .8;
          ctx.stroke();
        }
        ctx.restore();
      }

      function drawFogOscilloscope() {
        const x = 850;
        const y = 18;
        const width = 396;
        const height = 62;
        panel(x, y, width, height, "rgba(10, 23, 31, .88)");
        text("FOG FORECAST  /  SQUALL OSCILLOSCOPE", x + 10, y + 10, 7, "#91a39e", "left", 600);
        const left = x + 10;
        const top = y + 20;
        const chartWidth = width - 20;
        const chartHeight = 32;
        ctx.strokeStyle = "rgba(127, 163, 154, .16)";
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          const gy = top + chartHeight * i / 4;
          ctx.beginPath();
          ctx.moveTo(left, gy);
          ctx.lineTo(left + chartWidth, gy);
          ctx.stroke();
        }

        const wave = waveSpecs[state.wave - 1];
        const timeBase = state.mode === gameState.MENU ? state.visualTime : state.elapsed;
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const progress = i / 48;
          const future = progress * 24;
          const density = .52 + wave.fogAmplitude * Math.sin((timeBase + future) * .19) +
            .1 * Math.sin((timeBase + future) * .51 + .8);
          const px = left + progress * chartWidth;
          const py = top + chartHeight * (1 - clamp(density, .12, .95));
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = "#75c7ac";
        ctx.lineWidth = 1.4;
        ctx.shadowColor = "#65d6b7";
        ctx.shadowBlur = 5;
        ctx.stroke();
        ctx.shadowBlur = 0;
        const playheadX = left + ((timeBase * .035) % 1) * chartWidth;
        ctx.beginPath();
        ctx.moveTo(playheadX, top - 1);
        ctx.lineTo(playheadX, top + chartHeight + 1);
        ctx.strokeStyle = "#e3c17b";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      function drawConsole() {
        text("01  /  POWER CONSOLE", 35, 117, 11, "#d5bb82", "left", 700);
        text("NICHROME FIELD RHEOSTAT", 35, 145, 9, "#798e91", "left", 600);
        drawRheostat();
        drawSteamPuffs();
        panel(34, 449, 252, 92, "#0e1b27");
        text("LINE RESISTANCE", 50, 470, 9, "#899b99", "left", 600);
        text(`${state.coilResistance.toFixed(1)} Ω`, 50, 499, 25, state.coilResistance < 15 ? "#ff9b55" : "#e4d3a9", "left", 600);
        text("5.0", 50, 526, 9, "#697c7f");
        text("100.0 Ω", 270, 526, 9, "#697c7f", "right");

        panel(34, 399, 252, 38, state.lowerClutchTimer > 0 ? "#483b2d" : "#101d2a");
        ctx.fillStyle = state.lowerClutchTimer > 0 ? "#b89458" : "#283a3d";
        roundedRect(42, 406, 72, 24, 3);
        ctx.fill();
        text(state.lowerClutchTimer > 0 ? "BRAKING" : "CLUTCH", 78, 418, 8, "#ead5a6", "center", 700);
        text("TRACK B  /  SPACE", 126, 416, 8, "#97a59b", "left", 600);
        const clutchStatus = state.lowerClutchTimer > 0
          ? `${state.lowerClutchTimer.toFixed(1)}s`
          : state.clutchCooldown > 0 ? `RECHARGE ${state.clutchCooldown.toFixed(1)}s` : "READY";
        text(clutchStatus, 274, 416, 8, state.clutchCooldown > 0 && state.lowerClutchTimer <= 0 ? "#8d9a8f" : "#d6bb82", "right", 600);

        drawAmmeter();
        drawThermometer();
        text("A / D  OR  ← / →  ·  ADJUST", 35, 685, 9, "#7d9293", "left", 600);
      }

      function drawRheostat() {
        const cx = 160;
        const cy = 334;
        const radius = 105;
        ctx.save();
        ctx.shadowColor = "rgba(255, 126, 48, .3)";
        ctx.shadowBlur = state.coilResistance < 25 ? (25 - state.coilResistance) * 1.3 : 3;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, TAU);
        ctx.strokeStyle = "#8d7447";
        ctx.lineWidth = 17;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, Math.PI, TAU);
        ctx.strokeStyle = "#d2ae6b";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        for (let i = 0; i < 20; i++) {
          const angle = Math.PI + (i / 19) * Math.PI;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          const glow = clamp((25 - state.coilResistance) / 20, 0, 1) * (.55 + .45 * Math.sin(state.elapsed * 16 + i));
          ctx.beginPath();
          ctx.arc(x, y, 5.2, 0, TAU);
          ctx.fillStyle = glow > 0 ? `rgba(255, ${Math.round(88 + 84 * (1 - glow))}, 48, ${.55 + glow * .4})` : "#57a899";
          ctx.shadowColor = glow > 0 ? "#ff522b" : "#45c8aa";
          ctx.shadowBlur = glow > 0 ? 12 + glow * 13 : 7;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "#d9c18a";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const range = (state.coilResistance - 5) / 95;
        const angle = Math.PI + range * Math.PI;
        const armX = cx + Math.cos(angle) * (radius - 9);
        const armY = cy + Math.sin(angle) * (radius - 9);
        ctx.beginPath();
        ctx.moveTo(cx, cy + 10);
        ctx.lineTo(armX, armY);
        ctx.strokeStyle = "#cd8150";
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.shadowColor = "rgba(244, 137, 79, .65)";
        ctx.shadowBlur = 7;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(cx, cy + 10, 10, 0, TAU);
        ctx.fillStyle = "#a97245";
        ctx.fill();
        ctx.strokeStyle = "#f0c687";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        text("5 Ω", 43, 357, 9, "#9caa9f", "left");
        text("100 Ω", 276, 357, 9, "#9caa9f", "right");
        text("COPPER WIPER", 160, 386, 9, "#8da2a0", "center", 600);
      }

      function drawAmmeter() {
        panel(34, 552, 120, 110, "#0e1b27");
        text("LINE AMPS", 46, 568, 8, "#91a1a0", "left", 600);
        const cx = 94;
        const cy = 629;
        const r = 43;
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI, TAU);
        ctx.strokeStyle = "#b4965e";
        ctx.lineWidth = 2;
        ctx.stroke();
        for (let i = 0; i <= 5; i++) {
          const a = Math.PI + i * Math.PI / 5;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
          ctx.lineTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40);
          ctx.strokeStyle = "#b5a77c";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        const reading = clamp(state.amperage / 12, 0, 1);
        const a = Math.PI + reading * Math.PI;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
        ctx.strokeStyle = state.amperage > 8 ? "#ff7853" : "#e6d1a0";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, TAU);
        ctx.fillStyle = "#ba9458";
        ctx.fill();
        text(`${state.amperage.toFixed(1)} A`, 94, 646, 12, "#d9c99d", "center", 600);
        text("0", 48, 619, 7, "#7e8d88");
        text("12", 139, 619, 7, "#7e8d88", "right");
      }

      function drawThermometer() {
        panel(166, 552, 120, 110, "#0e1b27");
        text("FILAMENT TEMP", 178, 568, 8, "#91a1a0", "left", 600);
        const x = 198;
        const top = 586;
        const bottom = 638;
        const fill = (state.filamentTemp - 18) / 82;
        ctx.beginPath();
        ctx.roundRect(x - 5, top, 10, bottom - top, 5);
        ctx.fillStyle = "#07111a";
        ctx.fill();
        ctx.strokeStyle = "#a68a58";
        ctx.lineWidth = 1;
        ctx.stroke();
        const hotY = lerp(bottom - 6, top + 5, fill);
        ctx.beginPath();
        ctx.roundRect(x - 2, hotY, 4, bottom - hotY - 5, 2);
        ctx.fillStyle = state.filamentTemp > 82 ? "#ff6846" : "#e49a56";
        if (state.filamentTemp > 82 && Math.sin(state.elapsed * 22) > 0) ctx.fillStyle = "#f7d56d";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, bottom, 9, 0, TAU);
        ctx.fillStyle = state.filamentTemp > 82 ? "#ff6846" : "#c77e4c";
        ctx.fill();
        for (let i = 0; i < 5; i++) {
          const ty = bottom - i * 11;
          ctx.beginPath();
          ctx.moveTo(x + 9, ty);
          ctx.lineTo(x + 15, ty);
          ctx.strokeStyle = "#a38a5e";
          ctx.stroke();
        }
        text(`${Math.round(state.filamentTemp)}°`, 229, 607, 20, state.filamentTemp > 82 ? "#ff8359" : "#ded0a7", "left", 600);
        text(state.breakerTimer > 0 ? `TRIP ${state.breakerTimer.toFixed(1)}s` : "THERMAL", 229, 634, 8, state.breakerTimer > 0 ? "#ff8861" : "#738986", "left", 600);
      }

      function drawTrack(track, label) {
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i <= 100; i++) {
          const point = pointOnPath(track, i / 100, pathScratch.track);
          if (i === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        }
        ctx.strokeStyle = "rgba(0, 0, 0, .48)";
        ctx.lineWidth = 36;
        ctx.stroke();
        ctx.strokeStyle = "#5f5037";
        ctx.lineWidth = 29;
        ctx.stroke();
        ctx.strokeStyle = `rgba(87, 211, 183, ${.06 + state.conveyorSpeed * .09})`;
        ctx.lineWidth = 8;
        ctx.shadowColor = "#54ddbd";
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#b0955d";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([6, 9]);
        ctx.lineDashOffset = -state.elapsed * (14 + state.conveyorSpeed * 32);
        ctx.strokeStyle = "rgba(225, 203, 151, .46)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        text(label, 365, track === "upper" ? 253 : 467, 8, "#8b9b8f", "left", 600);
      }

      function drawGear(x, y, radius, direction = 1) {
        const teeth = 12;
        const rotation = state.gearAngle * direction * (y > 360 && state.lowerClutchTimer > 0 ? 0 : 1);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        ctx.beginPath();
        for (let i = 0; i < teeth * 4; i++) {
          const angle = (i / (teeth * 4)) * TAU;
          const r = radius * (i % 4 < 2 ? 1 : .82);
          const px = Math.cos(angle) * r;
          const py = Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = "#927446";
        ctx.fill();
        ctx.strokeStyle = "#d2b579";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, radius * .57, 0, TAU);
        ctx.fillStyle = "#14222b";
        ctx.fill();
        ctx.strokeStyle = "#d2b579";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-radius * .42, 0);
        ctx.lineTo(radius * .42, 0);
        ctx.moveTo(0, -radius * .42);
        ctx.lineTo(0, radius * .42);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, radius * .12, 0, TAU);
        ctx.fillStyle = "#d8bc82";
        ctx.fill();
        ctx.restore();
      }

      function drawConveyor() {
        text("02  /  CONVEYOR ASSEMBLY", 340, 117, 11, "#d5bb82", "left", 700);
        text("DUAL-TRACK PRISM FEED  ·  WAVE " + String(state.wave).padStart(2, "0"), 340, 139, 9, "#829595", "left", 600);

        drawBeam();
        drawDustMotes();
        drawTrack("upper", "UPPER TRACK  /  1.00 : 1");
        const lowerRatio = waveSpecs[state.wave - 1].lowerRatio.toFixed(2);
        drawTrack("lower", state.lowerClutchTimer > 0 ? "LOWER TRACK  /  CLUTCHED" : `LOWER TRACK  /  ${lowerRatio} : 1`);
        for (const gear of GEAR_LAYOUT) drawGear(gear[0], gear[1], gear[2], gear[3]);

        drawTurntable();
        prisms.forEach(drawPrism);
        drawShards();
        drawStatusStrip();
      }

      function drawTurntable() {
        const x = 640;
        const y = 360;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(state.gearAngle * .18);
        ctx.beginPath();
        ctx.arc(0, 0, 48, 0, TAU);
        ctx.fillStyle = "#17232a";
        ctx.fill();
        ctx.strokeStyle = "#c7a461";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 37, 0, TAU);
        ctx.strokeStyle = "rgba(209, 176, 112, .45)";
        ctx.lineWidth = 1;
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const angle = i * TAU / 8;
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * 42, Math.sin(angle) * 42, 2.4, 0, TAU);
          ctx.fillStyle = "#e0c48a";
          ctx.fill();
        }
        ctx.restore();
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(state.diverter * .45);
        ctx.beginPath();
        ctx.moveTo(-25, 0);
        ctx.lineTo(24, 0);
        ctx.strokeStyle = "#d3a65c";
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-25, 0, 5, 0, TAU);
        ctx.fillStyle = "#e8ce91";
        ctx.fill();
        ctx.restore();
        text("AUTO DIVERTER", x, 422, 8, "#c2a872", "center", 600);
      }

      function drawBeam() {
        const intensity = state.beamIntensity;
        const x1 = 388;
        const x2 = 1120;
        const y = 360;
        ctx.save();
        const beamAlpha = intensity * (.11 + .05 * Math.sin(state.elapsed * 4)) * (1 - state.fogDensity * .38);
        const spread = 48 + intensity * 65;
        const gradient = ctx.createLinearGradient(x1, y, x2, y);
        gradient.addColorStop(0, `rgba(238, 174, 85, ${beamAlpha * .15})`);
        gradient.addColorStop(.58, `rgba(240, 191, 107, ${beamAlpha * .55})`);
        gradient.addColorStop(1, `rgba(255, 225, 160, ${beamAlpha})`);
        ctx.shadowColor = "#f3bd72";
        ctx.shadowBlur = 14 * intensity;
        ctx.beginPath();
        ctx.moveTo(x1, y - 10);
        ctx.lineTo(x2, y - spread);
        ctx.lineTo(x2, y + spread);
        ctx.lineTo(x1, y + 10);
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.stroke();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(x1, y, 15, 0, TAU);
        ctx.fillStyle = "#d79b5e";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 220, 151, .8)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x1, y, 5, 0, TAU);
        ctx.fillStyle = "#fff0bc";
        ctx.shadowColor = "#ffc26b";
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      function drawPrismSilhouette(targetContext, kind, size) {
        targetContext.beginPath();
        if (kind === "BULLSEYE") {
          targetContext.moveTo(0, -size);
          targetContext.lineTo(size * .82, 0);
          targetContext.lineTo(0, size);
          targetContext.lineTo(-size * .82, 0);
        } else if (kind === "DIOPTRIC") {
          targetContext.moveTo(-size * .76, -size * .7);
          targetContext.lineTo(size * .82, -size * .7);
          targetContext.lineTo(size, size * .65);
          targetContext.lineTo(-size * .58, size * .8);
        } else {
          targetContext.moveTo(-size * .8, -size * .48);
          targetContext.lineTo(size * .75, -size * .86);
          targetContext.lineTo(size, size * .42);
          targetContext.lineTo(-size * .25, size);
          targetContext.lineTo(-size, size * .15);
        }
        targetContext.closePath();
      }

      function drawPrism(prism) {
        const point = pointOnPath(prism.track, prism.progress, prism.sample);
        const size = prism.kind === "DIOPTRIC" ? 19 : prism.kind === "BULLSEYE" ? 17 : 20;
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(prism.rotation);
        const colors = PRISM_COLORS[prism.kind];
        const gradient = ctx.createLinearGradient(-size, -size, size, size);
        gradient.addColorStop(0, colors[0]);
        gradient.addColorStop(1, colors[1]);
        ctx.shadowColor = "#6ce9ce";
        ctx.shadowBlur = 12;
        drawPrismSilhouette(ctx, prism.kind, size);
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(183, 255, 232, .92)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-size * .48, -size * .42);
        ctx.lineTo(size * .35, -size * .12);
        ctx.lineTo(size * .12, size * .58);
        ctx.strokeStyle = "rgba(222, 255, 245, .7)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-size * .62, size * .28);
        ctx.lineTo(size * .48, size * .23);
        ctx.strokeStyle = "rgba(112, 255, 226, .42)";
        ctx.stroke();
        const beamProgress = (point.x - 388) / (1120 - 388);
        const beamSpread = 48 + state.beamIntensity * 65;
        if (state.beamIntensity > .08 && beamProgress >= 0 && Math.abs(point.y - 360) < 10 + beamSpread * beamProgress) {
          ctx.globalCompositeOperation = "screen";
          ctx.beginPath();
          ctx.ellipse(-size * .28, -size * .3, size * .29, size * .14, -.48, 0, TAU);
          ctx.fillStyle = `rgba(255, 245, 204, ${.24 + state.beamIntensity * .46})`;
          ctx.fill();
        }
        ctx.restore();
        text(prism.kind, point.x, point.y - size - 13, 7, "#a9c5b9", "center", 600);
      }

      function drawSteamPuffs() {
        for (const puff of steamPuffs) {
          ctx.save();
          ctx.globalAlpha = puff.life * .28;
          ctx.beginPath();
          ctx.arc(puff.x, puff.y, puff.radius, 0, TAU);
          ctx.fillStyle = "#d4e0d1";
          ctx.fill();
          ctx.restore();
        }
      }

      function drawDustMotes() {
        if (state.beamIntensity < .08) return;
        const spread = 48 + state.beamIntensity * 65;
        ctx.save();
        ctx.fillStyle = "rgba(255, 225, 164, .76)";
        for (const mote of dustMotes) {
          const progress = (mote.x - 388) / (1120 - 388);
          if (progress < 0 || progress > 1 || Math.abs(mote.y - 360) > 10 + spread * progress) continue;
          ctx.globalAlpha = state.beamIntensity * (.2 + .3 * (.5 + .5 * Math.sin(state.visualTime * 1.8 + mote.phase)));
          ctx.beginPath();
          ctx.arc(mote.x, mote.y, mote.size, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }

      function drawShards() {
        for (const shard of shards) {
          ctx.save();
          ctx.globalAlpha = shard.alpha;
          ctx.translate(shard.x, shard.y);
          ctx.rotate(shard.rotation);
          ctx.beginPath();
          ctx.moveTo(0, -shard.size);
          ctx.lineTo(shard.size * .72, shard.size * .68);
          ctx.lineTo(-shard.size * .7, shard.size * .42);
          ctx.closePath();
          ctx.fillStyle = "#65d7c2";
          ctx.fill();
          ctx.strokeStyle = "rgba(209, 255, 241, .82)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      }

      function drawStatusStrip() {
        panel(340, 552, 603, 89, "rgba(12, 25, 35, .9)");
        text("OPTICAL OUTPUT", 358, 572, 9, "#92a4a0", "left", 600);
        text(`${Math.round(state.beamIntensity * 100)}%`, 358, 605, 23, state.beamIntensity > .3 ? "#78d9bd" : "#b58b61", "left", 600);
        ctx.fillStyle = "#172a32";
        ctx.fillRect(425, 597, 144, 9);
        const beam = ctx.createLinearGradient(425, 0, 569, 0);
        beam.addColorStop(0, "#56b9a2");
        beam.addColorStop(1, "#e1c276");
        ctx.fillStyle = beam;
        ctx.fillRect(425, 597, 144 * state.beamIntensity, 9);
        text("CONVEYOR DRIVE", 598, 572, 9, "#92a4a0", "left", 600);
        text(`${Math.round(state.conveyorSpeed * 100)}%`, 598, 605, 23, "#d6bb82", "left", 600);
        ctx.fillStyle = "#172a32";
        ctx.fillRect(692, 597, 144, 9);
        ctx.fillStyle = "#ba9860";
        ctx.fillRect(692, 597, 144 * clamp(state.conveyorSpeed / 1.15, 0, 1), 9);
        text("VOLTAGE", 858, 572, 9, "#92a4a0", "left", 600);
        text(`${state.voltage} V`, 858, 605, 20, "#d6bb82", "left", 600);
      }

      function drawRightZone() {
        text("03  /  FOG & TARGET", 980, 117, 11, "#d5bb82", "left", 700);
        text("LANTERN APERTURE  /  RANGE 2.4 NM", 980, 139, 8, "#829595", "left", 600);
        drawFog();
        drawTargetTelegraph();
        drawTargetIndicators();

        panel(980, 510, 266, 76, "#0e1b27");
        text("FOG DENSITY", 996, 530, 9, "#91a1a0", "left", 600);
        text(`${Math.round(state.fogDensity * 100)}%`, 1230, 530, 12, "#d1c39e", "right", 600);
        ctx.fillStyle = "#1b2b32";
        ctx.fillRect(996, 546, 234, 7);
        ctx.fillStyle = "#71938b";
        ctx.fillRect(996, 546, 234 * state.fogDensity, 7);
        text("SCORE", 996, 568, 8, "#758a88", "left", 600);
        text(String(state.score).padStart(3, "0"), 1230, 568, 16, "#e0cc9b", "right", 600);

        panel(980, 600, 266, 49, "#0e1b27");
        ctx.beginPath();
        ctx.arc(1000, 617, 5, 0, TAU);
        ctx.strokeStyle = state.integrity < 100 ? "#df835e" : "#79bea4";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (state.integrity < 100) {
          ctx.beginPath();
          ctx.moveTo(1001, 612);
          ctx.lineTo(998, 617);
          ctx.lineTo(1002, 619);
          ctx.lineTo(999, 622);
          ctx.strokeStyle = "#df835e";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        text("LENS INTEGRITY", 1010, 617, 8, "#91a1a0", "left", 600);
        text(`${Math.round(state.integrity)}%`, 1230, 617, 11, state.integrity < 35 ? "#ff795e" : "#d6c69d", "right", 600);
        ctx.fillStyle = "#1b2b32";
        ctx.fillRect(996, 632, 234, 6);
        ctx.fillStyle = state.integrity < 35 ? "#d46d54" : "#72b89e";
        ctx.fillRect(996, 632, 234 * (state.integrity / 100), 6);
        text("KEEP THE BEAM IN THE GREEN", 1113, 680, 8, "#748b89", "center", 600);
      }

      function drawFog() {
        ctx.save();
        ctx.beginPath();
        ctx.rect(960, 192, 300, 304);
        ctx.clip();
        for (let i = 0; i < fogBuffers.length; i++) {
          const width = 480;
          const speed = 5 + i * 8;
          const offset = (state.elapsed * speed + i * 137) % width;
          const y = 206 + i * 76 + Math.sin(state.elapsed * (.18 + i * .04) + i) * 12;
          ctx.globalAlpha = state.fogDensity * (.44 - i * .08);
          for (let x = 960 - offset; x < 1280; x += width) {
            ctx.drawImage(fogBuffers[i], x, y, width, 220);
          }
        }
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = .32;
        ctx.fillStyle = "#bed0c6";
        ctx.font = '9px "Segoe UI", sans-serif';
        ctx.textAlign = "left";
        ctx.fillText("SEA FOG  ·  WIND NNW", 980, 478);
        ctx.fillText(`VISIBILITY  ${(4.2 - state.fogDensity * 2.5).toFixed(1)} NM`, 980, 493);
        ctx.restore();
      }

      function drawTargetTelegraph() {
        panel(980, 157, 266, 56, "rgba(12, 25, 35, .92)");
        text("TARGET TELEGRAPH  /  NEXT THREE", 990, 168, 7, "#91a39e", "left", 600);
        for (let i = 0; i < 3; i++) {
          const x = 988 + i * 83;
          const kind = targetQueue[i] || prismKinds[0];
          roundedRect(x, 177, 77, 29, 3);
          ctx.fillStyle = i === 0 ? "rgba(164, 130, 77, .25)" : "rgba(18, 34, 43, .85)";
          ctx.fill();
          ctx.strokeStyle = i === 0 ? "rgba(220, 184, 116, .8)" : "rgba(157, 139, 96, .3)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.save();
          ctx.translate(x + 13, 191);
          drawPrismSilhouette(ctx, kind, 6);
          ctx.fillStyle = "#80d9c2";
          ctx.fill();
          ctx.strokeStyle = "rgba(215, 255, 238, .85)";
          ctx.lineWidth = .7;
          ctx.stroke();
          ctx.restore();
          text(kind, x + 24, 191, 6, i === 0 ? "#e4d3a6" : "#8fa69e", "left", 600);
        }
      }

      function drawTargetIndicators() {
        const currentTarget = targetQueue[0] || prismKinds[0];
        targetBufferCtx.clearRect(0, 0, targetBuffer.width, targetBuffer.height);
        for (const y of TARGET_BUFFER_CENTERS) {
          targetBufferCtx.save();
          targetBufferCtx.translate(120, y);
          drawPrismSilhouette(targetBufferCtx, currentTarget, 19);
          targetBufferCtx.fillStyle = "rgba(82, 226, 190, .56)";
          targetBufferCtx.fill();
          targetBufferCtx.strokeStyle = "rgba(212, 255, 237, .95)";
          targetBufferCtx.lineWidth = 1.5;
          targetBufferCtx.stroke();
          targetBufferCtx.restore();
        }

        const socketX = 1120;
        for (let index = 0; index < SOCKET_CENTERS.length; index++) {
          const y = SOCKET_CENTERS[index];
          ctx.beginPath();
          ctx.arc(socketX, y, 39, 0, TAU);
          ctx.fillStyle = "rgba(8, 17, 24, .76)";
          ctx.fill();
          ctx.strokeStyle = "#c5a366";
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(socketX, y, 29, 0, TAU);
          ctx.strokeStyle = "rgba(112, 231, 198, .62)";
          ctx.lineWidth = 1.5;
          ctx.shadowColor = "#68e5c4";
          ctx.shadowBlur = 5 + state.beamIntensity * 10;
          ctx.stroke();
          ctx.shadowBlur = 0;
          text(index === 0 ? "UPPER SOCKET" : "LOWER SOCKET", 1120, y + 49, 7, "#c1a873", "center", 600);
        }

        ctx.save();
        ctx.globalAlpha = .42 + state.beamIntensity * .52;
        const amplitude = 8 * state.fogDensity * (1 - state.beamIntensity * .82);
        for (let y = 0; y < targetBuffer.height; y += 4) {
          const shift = Math.sin(y * .13 + state.elapsed * 2.4) * amplitude;
          ctx.drawImage(targetBuffer, 0, y, targetBuffer.width, 4, 1000 + shift, 220 + y, targetBuffer.width, 4);
        }
        ctx.restore();

        text(currentTarget, 1120, 252, 7, "#9ec6b8", "center", 600);
        text(currentTarget, 1120, 382, 7, "#9ec6b8", "center", 600);
        ctx.beginPath();
        ctx.arc(1120, 360, 16, 0, TAU);
        ctx.fillStyle = `rgba(255, 217, 143, ${.07 + state.beamIntensity * .18})`;
        ctx.fill();
      }

      function drawFooter() {
        ctx.strokeStyle = "rgba(173, 136, 74, .28)";
        ctx.beginPath();
        ctx.moveTo(34, 666);
        ctx.lineTo(1246, 666);
        ctx.stroke();
        text(state.mode === gameState.PLAYING ? "SYSTEM ONLINE  ·  AUTO DIVERTER ACTIVE" : "SYSTEM STANDBY", 340, 680, 8, "#829394", "left", 600);
        text(`CHAIN x${state.combo}  ·  SCORE ${state.navigationPoints}`, 700, 680, 8, state.combo >= 3 ? "#e4c47f" : "#829394", "center", 600);
        text("ESC / P PAUSE  ·  H HELP", 1246, 680, 8, "#829394", "right", 600);
        const flareStatus = state.flareTimer > 0 ? `ACTIVE ${state.flareTimer.toFixed(1)}s` :
          state.flareCooldown > 0 ? `${Math.ceil(state.flareCooldown)}s` : "READY";
        const repairStatus = state.repairCooldown > 0 ? `${Math.ceil(state.repairCooldown)}s` : "READY";
        panel(500, 687, 142, 21, state.flareTimer > 0 ? "rgba(57, 91, 77, .92)" : "rgba(12, 25, 35, .9)");
        text(`F  FLARE ${flareStatus}`, 571, 698, 7, "#d6c79f", "center", 600);
        ctx.fillStyle = "#172a32";
        ctx.fillRect(510, 705, 122, 2);
        ctx.fillStyle = state.flareTimer > 0 ? "#70d6b1" : "#c8a667";
        ctx.fillRect(510, 705, 122 * (1 - state.flareCooldown / 25), 2);
        panel(650, 687, 142, 21, "rgba(12, 25, 35, .9)");
        text(`R  REPAIR ${repairStatus}`, 721, 698, 7, "#d6c79f", "center", 600);
        ctx.fillStyle = "#172a32";
        ctx.fillRect(660, 705, 122, 2);
        ctx.fillStyle = "#c8a667";
        ctx.fillRect(660, 705, 122 * (1 - state.repairCooldown / 30), 2);
        text(`M SOUND ${audioEngine.isMuted() ? "OFF" : "ON"}  ·  C CONTRAST ${state.highContrast ? "ON" : "OFF"}  ·  V MOTION ${state.reducedMotion ? "REDUCED" : "FULL"}`,
          1246, 697, 7, "#91a39e", "right", 600);
      }

      function drawTutorial() {
        if (state.mode !== gameState.PLAYING || state.wave !== 1 || state.deliveries >= 2 || state.elapsed >= 30) return;
        const alpha = clamp((30 - state.elapsed) / 4, .25, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        panel(340, 158, 290, 34, "rgba(12, 27, 35, .9)");
        text("DRAG RHEOSTAT TO MODULATE SPEED & BEAM", 354, 175, 7, "#d5c28e", "left", 600);
        ctx.beginPath();
        ctx.moveTo(347, 175);
        ctx.lineTo(329, 175);
        ctx.lineTo(334, 171);
        ctx.moveTo(329, 175);
        ctx.lineTo(334, 179);
        ctx.strokeStyle = "#d5c28e";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        panel(640, 158, 303, 34, "rgba(12, 27, 35, .9)");
        text("CUT THROUGH FOG TO READ TARGET", 654, 175, 8, "#d5c28e", "left", 600);
        ctx.beginPath();
        ctx.moveTo(928, 175);
        ctx.lineTo(949, 175);
        ctx.lineTo(944, 171);
        ctx.moveTo(949, 175);
        ctx.lineTo(944, 179);
        ctx.stroke();
        ctx.restore();
      }

      function drawLensRays() {
        ctx.save();
        const pulse = .9 + .1 * Math.sin(state.visualTime * 1.3);
        const bloom = ctx.createRadialGradient(640, 360, 12, 640, 360, 470);
        bloom.addColorStop(0, `rgba(105, 221, 193, ${.12 * pulse})`);
        bloom.addColorStop(.28, `rgba(221, 174, 101, ${.065 * pulse})`);
        bloom.addColorStop(1, "rgba(10, 19, 31, 0)");
        ctx.fillStyle = bloom;
        ctx.fillRect(0, 0, W, H);
        ctx.translate(640, 360);
        ctx.rotate(state.visualTime * .045);
        ctx.globalAlpha = .12 + .015 * Math.sin(state.visualTime * 1.3);
        for (let i = 0; i < 16; i++) {
          const angle = i * TAU / 16;
          const nextAngle = angle + .06;
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * 70, Math.sin(angle) * 70);
          ctx.lineTo(Math.cos(angle) * 900, Math.sin(angle) * 900);
          ctx.lineTo(Math.cos(nextAngle) * 900, Math.sin(nextAngle) * 900);
          ctx.lineTo(Math.cos(nextAngle) * 70, Math.sin(nextAngle) * 70);
          ctx.closePath();
          ctx.fillStyle = i % 2 === 0 ? "#e5bd74" : "#71c9b5";
          ctx.fill();
        }
        ctx.restore();
      }

      function drawOverlay(title, subtitle, buttonText) {
        ctx.fillStyle = "rgba(4, 10, 16, .72)";
        ctx.fillRect(0, 0, W, H);
        if (state.mode === gameState.MENU) drawLensRays();
        if (state.mode === gameState.MENU) {
          text(`CAREER LOG  ·  ${careerRecords.lifetimeGuided} SHIPS  ·  ${careerRecords.watchesCompleted} WATCHES  ·  ${careerRecords.badges.length} BADGES`,
            640, 201, 8, "#9db0aa", "center", 600);
        }
        ctx.save();
        ctx.shadowColor = "rgba(101, 225, 194, .24)";
        ctx.shadowBlur = 26;
        panel(370, 220, 540, 282, "rgba(13, 27, 37, .98)");
        ctx.restore();
        ctx.strokeStyle = "rgba(197, 158, 91, .55)";
        ctx.lineWidth = 1;
        roundedRect(382, 232, 516, 258, 5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(400, 244);
        ctx.lineTo(880, 244);
        ctx.strokeStyle = "rgba(114, 204, 181, .2)";
        ctx.stroke();
        text("NORTH ATLANTIC LIGHTHOUSE  /  STATION 07", 640, 267, 9, "#8fa09b", "center", 600);
        ctx.save();
        ctx.shadowColor = "rgba(238, 206, 139, .34)";
        ctx.shadowBlur = 16;
        text(title, 640, 315, 31, "#e8d5a5", "center", 700);
        ctx.restore();
        text(subtitle, 640, 356, 12, "#9db0aa", "center", 500);
        const isMenu = state.mode === gameState.MENU;
        const buttonY = isMenu ? 417 : 397;
        if (isMenu) {
          const descriptions = {
            CALM: "SLOWER TRAFFIC  ·  MORE MATCHES  ·  FULL INTEGRITY",
            STANDARD: "BALANCED SPEED  ·  STANDARD MATCH RATE",
            STORM: "FASTER TRAFFIC  ·  FEWER MATCHES  ·  85% INTEGRITY"
          };
          text(descriptions[state.difficulty], 640, 375, 8, "#91a39e", "center", 600);
          const options = Object.keys(difficultySpecs);
          options.forEach((difficulty, index) => {
            const x = 462 + index * 119;
            roundedRect(x, 386, 112, 24, 3);
            ctx.fillStyle = state.difficulty === difficulty ? "rgba(203, 164, 94, .46)" : "rgba(18, 34, 43, .9)";
            ctx.fill();
            ctx.strokeStyle = state.difficulty === difficulty ? "#e4c47f" : "rgba(157, 139, 96, .4)";
            ctx.stroke();
            text(difficultySpecs[difficulty].label, x + 56, 398, 8, "#ead5a6", "center", 700);
          });
        }
        const buttonGlow = .5 + .5 * Math.sin(state.visualTime * 3);
        const buttonFill = ctx.createLinearGradient(515, buttonY, 515, buttonY + 48);
        buttonFill.addColorStop(0, "#f0d496");
        buttonFill.addColorStop(1, "#b98e50");
        ctx.save();
        ctx.shadowColor = "rgba(231, 186, 105, .52)";
        ctx.shadowBlur = 8 + buttonGlow * 8;
        roundedRect(515, buttonY, 250, 48, 4);
        ctx.fillStyle = buttonFill;
        ctx.fill();
        ctx.restore();
        roundedRect(515, buttonY, 250, 48, 4);
        ctx.strokeStyle = "rgba(255, 237, 187, .84)";
        ctx.lineWidth = 1;
        ctx.stroke();
        text(buttonText, 640, buttonY + 24, 12, "#17232a", "center", 700);
        if (isMenu) {
          text("← / → DIFFICULTY  ·  H HELP  ·  M SOUND  ·  C CONTRAST  ·  V REDUCED MOTION", 640, 478, 7, "#829794", "center", 600);
        } else {
          text("A / D OR ← / → TO SET RESISTANCE  ·  KEEP FILAMENT BELOW 100°", 640, 468, 9, "#829794", "center", 600);
        }
      }

      function drawHelpOverlay() {
        ctx.fillStyle = "rgba(4, 10, 16, .86)";
        ctx.fillRect(0, 0, W, H);
        panel(320, 145, 640, 430, "rgba(13, 27, 37, .98)");
        ctx.strokeStyle = "rgba(197, 158, 91, .55)";
        ctx.strokeRect(332, 157, 616, 406);
        text("LIGHTHOUSE OPERATOR FIELD GUIDE", 640, 190, 10, "#9db0aa", "center", 600);
        text("GUIDE THE BEACON", 640, 225, 24, "#e8d5a5", "center", 700);
        const instructions = [
          "A / D or arrow keys  —  adjust rheostat current and conveyor speed",
          "SPACE  —  engage the lower-track clutch; P or ESC  —  pause",
          "F  —  fire a signal flare to clear fog for five seconds",
          "R  —  restore up to 18 lens integrity (30-second recharge)",
          "M  —  toggle sound     C  —  high contrast     V  —  reduced motion",
          "Match each prism to the target telegraph; wrong deliveries damage lenses.",
          "Keep filament temperature below 100° and guide 25 ships across five watches."
        ];
        instructions.forEach((instruction, index) =>
          text(instruction, 370, 278 + index * 31, 10, index < 5 ? "#d6c79f" : "#91a39e", "left", index < 5 ? 600 : 500));
        roundedRect(515, 510, 250, 42, 4);
        ctx.fillStyle = "#d4b77a";
        ctx.fill();
        ctx.strokeStyle = "#f0d99f";
        ctx.stroke();
        text("BACK TO WATCH  /  H", 640, 531, 11, "#17232a", "center", 700);
      }

      function drawSummaryOverlay() {
        const complete = state.mode === gameState.WATCH_COMPLETE;
        ctx.fillStyle = "rgba(4, 10, 16, .78)";
        ctx.fillRect(0, 0, W, H);
        panel(360, 145, 560, 430, "rgba(13, 27, 37, .98)");
        ctx.strokeStyle = "rgba(197, 158, 91, .55)";
        ctx.strokeRect(372, 157, 536, 406);
        text("NORTH ATLANTIC LIGHTHOUSE  /  WATCH LOG", 640, 181, 9, "#8fa09b", "center", 600);
        text(complete ? "WATCH COMPLETE" : "WATCH ENDED", 640, 219, 27, "#e8d5a5", "center", 700);
        text(complete ? "All five maritime waves have been guided." : "The beacon has gone dark. The watch is logged.", 640, 245, 10, "#9db0aa", "center", 500);

        text("SHIPS GUIDED", 402, 280, 8, "#91a39e", "left", 600);
        text(`${state.score} / ${TOTAL_SHIPS}`, 402, 301, 18, "#e3d0a2", "left", 600);
        text("PEAK AMPERAGE", 662, 280, 8, "#91a39e", "left", 600);
        text(`${state.peakAmperage.toFixed(1)} A`, 662, 301, 18, "#e3d0a2", "left", 600);
        text("COLLISIONS AVOIDED", 402, 334, 8, "#91a39e", "left", 600);
        text(String(state.collisionsAvoided), 402, 355, 18, "#e3d0a2", "left", 600);
        text("DELIVERY ACCURACY", 662, 334, 8, "#91a39e", "left", 600);
        const accuracy = state.deliveries ? Math.round(state.score / state.deliveries * 100) : 0;
        text(`${accuracy}%`, 662, 355, 18, "#e3d0a2", "left", 600);
        const grade = accuracy >= 95 ? "A" : accuracy >= 80 ? "B" : accuracy >= 65 ? "C" : "D";
        text("BEST CHAIN / WATCH GRADE", 402, 388, 8, "#91a39e", "left", 600);
        text(`${state.bestCombo}  /  ${grade}`, 402, 409, 18, "#e3d0a2", "left", 600);
        text("NAVIGATION SCORE", 662, 388, 8, "#91a39e", "left", 600);
        text(String(state.navigationPoints), 662, 409, 18, "#e3d0a2", "left", 600);
        text("LIFETIME GUIDED / WATCHES", 402, 442, 8, "#91a39e", "left", 600);
        text(`${careerRecords.lifetimeGuided}  /  ${careerRecords.watchesCompleted}`, 402, 463, 14, "#d6bb82", "left", 600);
        text("BEST SCORE / DIFFICULTY", 662, 442, 8, "#91a39e", "left", 600);
        text(`${difficultyHighScores[state.difficulty]}  /  ${difficultySpecs[state.difficulty].label}`, 662, 463, 12, "#d6bb82", "left", 600);
        const badgeText = state.badgesThisRun.length
          ? state.badgesThisRun.map(badge => achievementLabels[badge]).join("  ·  ")
          : `BADGES EARNED THIS WATCH: ${careerRecords.badges.length}`;
        text(badgeText, 640, 492, 8, "#9bd5c0", "center", 600);

        ctx.fillStyle = "#d4b77a";
        roundedRect(515, 516, 250, 38, 4);
        ctx.fill();
        ctx.strokeStyle = "#f0d99f";
        ctx.stroke();
        text("REPLAY", 640, 535, 11, "#17232a", "center", 700);
      }

      function draw() {
        drawGrid();
        ctx.save();
        const shake = !state.reducedMotion && state.shakeTimer > 0
          ? Math.sin(state.elapsed * 74) * state.shakeMagnitude * (state.shakeTimer / .26) : 0;
        ctx.translate(shake, -shake * .35);
        drawHeader();
        drawConsole();
        drawConveyor();
        drawRightZone();
        drawFooter();
        drawTutorial();
        if (state.messageTimer > 0 && state.mode === gameState.PLAYING) {
          const alpha = clamp(state.messageTimer * 2, 0, 1);
          ctx.save();
          ctx.globalAlpha = alpha;
          panel(476, 213, 328, 32, "rgba(12, 25, 35, .9)");
          text(state.message, 640, 229, 9, "#e5d19b", "center", 700);
          ctx.restore();
        }
        if (state.mode === gameState.MENU) {
          drawOverlay("G0922: FRESNEL RHEOSTAT", "Tune the lighthouse power grid. Guide the optics through the fog.", "START WATCH");
        } else if (state.mode === gameState.PAUSED) {
          drawOverlay("SYSTEM PAUSED", "The conveyor and thermal circuit are on hold.", "CLICK TO RESUME");
        } else if (state.mode === gameState.HELP) {
          drawHelpOverlay();
        } else if (state.mode === gameState.GAMEOVER || state.mode === gameState.WATCH_COMPLETE) {
          drawSummaryOverlay();
        }
        ctx.restore();
      }

      function frame(timestamp) {
        const dt = lastTime ? clamp((timestamp - lastTime) / 1000, 0, .05) : 0;
        lastTime = timestamp;
        update(dt);
        draw();
        animationFrame = requestAnimationFrame(frame);
      }

      function canvasPosition(event) {
        const rect = canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / cssScale, y: (event.clientY - rect.top) / cssScale };
      }

      function setResistance(value) {
        state.targetResistance = clamp(value, 5, 100);
        if (Math.abs(state.targetResistance - state.lastTickResistance) >= 4) {
          audioEngine.tick();
          state.lastTickResistance = state.targetResistance;
        }
      }

      function setDialFromPointer(point) {
        const cx = 160;
        const cy = 334;
        const dx = point.x - cx;
        const dy = point.y - cy;
        let angle = Math.atan2(dy, dx);
        if (angle < 0) angle += TAU;
        angle = clamp(angle, Math.PI, TAU);
        setResistance(5 + ((angle - Math.PI) / Math.PI) * 95);
      }

      canvas.addEventListener("pointerdown", event => {
        audioEngine.unlock();
        const point = canvasPosition(event);
        pointerDown = true;
        if (point.x < 300 && point.y > 210 && point.y < 400) {
          draggingDial = true;
          setDialFromPointer(point);
          canvas.setPointerCapture(event.pointerId);
          return;
        }
        if (state.mode === gameState.PLAYING && point.x >= 34 && point.x <= 286 && point.y >= 399 && point.y <= 437) {
          activateClutch();
          return;
        }
        if (state.mode === gameState.PLAYING && point.y >= 687 && point.y <= 708) {
          if (point.x >= 500 && point.x <= 642) activateFlare();
          else if (point.x >= 650 && point.x <= 792) activateRepair();
          return;
        }
        if (state.mode === gameState.GAMEOVER || state.mode === gameState.WATCH_COMPLETE) {
          if (point.x >= 515 && point.x <= 765 && point.y >= 516 && point.y <= 554) startGame();
        } else if (state.mode === gameState.HELP) {
          if (point.x >= 515 && point.x <= 765 && point.y >= 510 && point.y <= 552) openHelp();
        } else if (state.mode === gameState.MENU) {
          if (point.y >= 386 && point.y <= 410) {
            const optionIndex = Math.floor((point.x - 462) / 119);
            const option = Object.keys(difficultySpecs)[optionIndex];
            const optionLeft = 462 + optionIndex * 119;
            if (option && point.x >= optionLeft && point.x <= optionLeft + 112) {
              state.difficulty = option;
              savePreferences();
              audioEngine.tick();
            }
          } else if (point.x >= 515 && point.x <= 765 && point.y >= 417 && point.y <= 465) {
            startGame();
          }
        } else if (state.mode === gameState.PAUSED) {
          state.mode = gameState.PLAYING;
        } else if (point.x > 370 && point.x < 910 && point.y > 220 && point.y < 500) {
          state.mode = gameState.PAUSED;
        }
      });

      canvas.addEventListener("pointermove", event => {
        if (!draggingDial || !pointerDown) return;
        setDialFromPointer(canvasPosition(event));
      });
      canvas.addEventListener("pointerup", () => { pointerDown = false; draggingDial = false; });
      canvas.addEventListener("pointercancel", () => { pointerDown = false; draggingDial = false; });

      window.addEventListener("keydown", event => {
        audioEngine.unlock();
        const key = event.key.toLowerCase();
        if (key === "arrowleft" || key === "arrowright" || key === " ") event.preventDefault();
        if ((key === "m" || key === "c" || key === "v" || key === "h" || key === "?") && event.repeat) return;
        if (key === "m") { toggleSound(); return; }
        if (key === "c") { toggleHighContrast(); return; }
        if (key === "v") { toggleReducedMotion(); return; }
        if (key === "h" || key === "?") { openHelp(); return; }
        if (state.mode === gameState.MENU && (key === "arrowleft" || key === "arrowright")) {
          const options = Object.keys(difficultySpecs);
          const currentIndex = options.indexOf(state.difficulty);
          const direction = key === "arrowleft" ? -1 : 1;
          state.difficulty = options[(currentIndex + direction + options.length) % options.length];
          savePreferences();
          audioEngine.tick();
          return;
        }
        if (state.mode === gameState.HELP && (key === "escape" || key === "enter")) {
          openHelp();
          return;
        }
        if (key === " " && !event.repeat) {
          if (state.mode === gameState.PLAYING) activateClutch();
          else if (state.mode === gameState.MENU || state.mode === gameState.GAMEOVER || state.mode === gameState.WATCH_COMPLETE) startGame();
          return;
        }
        if (state.mode === gameState.PLAYING && (key === "a" || key === "arrowleft")) setResistance(state.targetResistance - 5);
        if (state.mode === gameState.PLAYING && (key === "d" || key === "arrowright")) setResistance(state.targetResistance + 5);
        if (key === "f" && !event.repeat) activateFlare();
        if (key === "r" && !event.repeat) activateRepair();
        if (key === "escape" || key === "p") {
          if (state.mode === gameState.PLAYING) state.mode = gameState.PAUSED;
          else if (state.mode === gameState.PAUSED) state.mode = gameState.PLAYING;
        }
        if (key === "enter" && (state.mode === gameState.MENU || state.mode === gameState.GAMEOVER || state.mode === gameState.WATCH_COMPLETE)) startGame();
        else if (key === "enter" && state.mode === gameState.PAUSED) state.mode = gameState.PLAYING;
      });

      window.addEventListener("resize", resizeCanvas);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden && state.mode === gameState.PLAYING) {
          state.mode = gameState.PAUSED;
          setMessage("WATCH AUTO-PAUSED  /  RETURN AND RESUME", 3);
        }
      });
      applyDisplayPreferences();
      buildBackdrop();
      resizeCanvas();
      animationFrame = requestAnimationFrame(frame);
      window.addEventListener("pagehide", () => cancelAnimationFrame(animationFrame), { once: true });
    })();
