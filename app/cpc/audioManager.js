const { AbstractAudioManager } = await import('../svision/js/audio/abstractAudioManager.js?ver='+window.srcVersion);
const { AudioWorkletHandler } = await import('../svision/js/audio/audioWorkletHandler.js?ver='+window.srcVersion);
const { AudioScriptProcessorHandler } = await import('../svision/js/audio/audioScriptProcessorHandler.js?ver='+window.srcVersion);
const { AudioSilentHandler } = await import('../svision/js/audio/audioSilentHandler.js?ver='+window.srcVersion);
const { AudioChipHandler } = await import('../svision/js/audio/audioChipHandler.js?ver='+window.srcVersion);
const { TitleTune } = await import('./titleTune.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
// begin code

/**
 * Audio manager of the CPC version. One slider, SOUNDS (R-024), kept in the
 * cookie the other versions of the game use too.
 *
 * ★ The original's sound is the machine's chip, the AY-3-8912, driven by
 * the firmware: the bus **`sounds`** is **the chip itself** (svision
 * `audio/chip/ay.js` at 1 MHz) in an AudioWorklet (`AudioChipHandler`,
 * `ChipStream`) fed with the writes the firmware's sound manager makes
 * (svision `CPCSoundManager` under titleTune.js). It plays **the title's
 * tune** — on the title, through the demo and on the title at the end of
 * LOAD TAPE: a model opens the bus and calls {@link AudioManager#playTune}
 * from its loop, a frame of the stream a hundredth of a second of the
 * machine — and the sample of the SOUNDS dialog, the tune's beginning. A
 * model that takes the tune over ({@link AudioManager#carryTune}) has a
 * new bus and a new chip: its first frame is the chip's registers as the
 * firmware has left them.
 *
 * ★ **The tape is silent**: the CPC 464 does not play its cassette through
 * the speaker, and the tape's own loader makes no sound either. A model may
 * still hand over a **sound source** while it runs (`soundSource`), a
 * function `(sound, sampleRate, level, options)` that returns the pulse
 * data of a sound of that name or false, for a bus of another name;
 * {@link AudioManager.pulse} turns microseconds of the machine into
 * samples for it.
 *
 * ★ **The game's sound** (CPC-M6) is the same chip through the same
 * firmware on a bus of its own, **`game`**: the original gives the firmware
 * blocks of nine bytes (`SOUND QUEUE`) and the firmware plays them from its
 * interrupt. The worker says which blocks a screen has made
 * (`frame.sounds`), {@link AudioManager#hearFrame} keeps them for the
 * firmware's model (titleTune.js without its player, svision
 * `CPCSoundManager`) and {@link AudioManager#playGame}, called from the
 * model's loop, gives them to it and runs the firmware's hundredths of a
 * second that have come due, their writes go to the chip. ★ Nothing waits for a sound: the
 * original's loop goes on while the firmware plays. ? A sound starts with
 * the screen that made it, so it is placed by the remake's tick, not by the
 * original's frames. The remake's menu is silent (R-024).
 */
export class AudioManager extends AbstractAudioManager {

  /**
   * ★ The bus of the chip (`sounds` and `game` alike): the AY at 1 MHz, a frame of the stream a
   * hundredth of a second of the machine (three interrupts, 9 984 µs) and
   * the unit a write is placed by a microsecond. The writes are placed
   * 60 ms ahead of the audio thread. `gain` 3 brings the chip's own scale
   * up to the loudness of the sibling remakes at the same slider.
   */
  static get CHIP_OPTIONS() {
    return {chip: 'AY', chipSource: 'audio/chip/ay.js', clock: TitleTune.CLOCK,
            rate: 1000000/TitleTune.FRAME_US, lines: TitleTune.FRAME_US, latency: 0.06, maxLead: 0.25, gain: 3};
  } // CHIP_OPTIONS

  /** how many frames of the title tune the SOUNDS dialog plays: the first phrase of its melody, 6.4 s */
  static get SAMPLE_FRAMES() { return 640; }
  /** a model's loop that stood this long (a hidden tab) does not catch the tune up, in ms */
  static get TUNE_GAP_MS() { return 250; }

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the title tune (titleTune.js), built when data/cpc/sound.json is there
    this.titleTune = null;
    this.tuneData = null;
    // the tune as the title and the demo play it (openTune), or null
    this.tuneState = null;
    // the model that comes next takes the tune over (carryTune)
    this.tuneCarried = false;
    // the firmware's sound of a game (openGame): {sound, frame, anchor, …}, or null
    this.gameState = null;
    // the one slider, out of its cookie (the volume dialog writes it); 5 the
    // first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    // who knows the sounds this manager does not: the tape loading while it
    // runs (see the class comment), otherwise null
    this.soundSource = null;
  } // constructor

  /**
   * The model that comes next goes on with the tune where this one leaves
   * it (the title → the demo → the title).
   */
  carryTune() {
    this.tuneCarried = true;
  } // carryTune

  /**
   * The title's tune for a model that has just opened the bus `sounds`:
   * from its start (★ `$A465`), or — `carried`, and the model before said
   * {@link AudioManager#carryTune} — on from where it is.
   * @param {boolean} [carried] - Go on with the tune under way.
   */
  openTune(carried) {
    var tune = this.getTitleTune();
    var state = this.tuneState;
    if (carried && this.tuneCarried && state && tune) {
      // a new bus, a new chip: its registers first
      state.fresh = true;
      state.anchor = false;
    } else {
      if (tune) {
        tune.reset();
      }
      // frames of the stream sent, frames of the tune run, the chip's
      // registers as the firmware has left them (-1: never written)
      this.tuneState = {frame: 0, count: 0, registers: new Int16Array(14).fill(-1),
                        fresh: false, anchor: false, anchorFrame: 0, last: 0};
    }
    this.tuneCarried = false;
  } // openTune

  /**
   * How many times the tune has gone round since {@link AudioManager#openTune}
   * started it.
   * @returns {number}
   */
  tuneRounds() {
    return this.tuneState ? Math.floor(this.tuneState.count/TitleTune.ROUND_FRAMES) : 0;
  } // tuneRounds

  /** @returns {number} What a round of the tune takes, in ms. */
  tuneRoundMs() {
    return Math.round(TitleTune.ROUND_FRAMES*TitleTune.FRAME_US/1000);
  } // tuneRoundMs

  /**
   * ★ The tune up to now: every hundredth of a second of the machine that
   * has come due by the model's time is run — the firmware's interrupts
   * and, every other one, the player `$A49C` — and what the firmware
   * wrote goes to the chip of the bus `sounds`, a frame of its stream a
   * hundredth. The first frame of a bus that takes a tune over is the
   * chip's registers as the firmware has left them. A model that was not
   * called for a while (a hidden tab) goes on from where the tune is —
   * nothing is caught up.
   * @param {number} now - The model's time, in ms.
   */
  playTune(now) {
    var tune = this.getTitleTune();
    var state = this.tuneState;
    if (!tune || !state) {
      return;
    }
    this.runFirmware('sounds', state, tune, now);
  } // playTune

  /**
   * The firmware's hundredths of a second that have come due by a model's
   * time, their writes to the chip of a bus.
   * @param {string} bus - The bus of the chip.
   * @param {Object} state - {frame, count, registers, fresh, anchor, anchorFrame, last}.
   * @param {TitleTune} sound - The firmware (and the player over it).
   * @param {number} now - The model's time, in ms.
   * @param {Function} [feed] - Called before every hundredth with `state`:
   *        what the firmware is to be given first.
   */
  runFirmware(bus, state, sound, now, feed) {
    var frameMs = TitleTune.FRAME_US/1000;
    if (state.anchor === false || now-state.last > AudioManager.TUNE_GAP_MS) {
      state.anchor = now;
      state.anchorFrame = state.frame;
    }
    state.last = now;
    var due = state.anchorFrame+Math.floor((now-state.anchor)/frameMs)+1;
    var i;
    while (state.frame < due) {
      var writes = [];
      if (state.fresh) {
        state.fresh = false;
        // the mixer first, the volumes last
        var order = [7, 0, 1, 2, 3, 4, 5, 6, 11, 12, 13, 8, 9, 10];
        for (i = 0; i < order.length; i++) {
          if (state.registers[order[i]] >= 0) {
            writes.push([0, order[i], state.registers[order[i]]]);
          }
        }
      } else {
        if (feed) {
          feed(state);
        }
        var frame = sound.frame();
        state.count++;
        for (i = 0; i < frame.length; i++) {
          writes.push([0, frame[i][0], frame[i][1]]);
        }
      }
      for (i = 0; i < writes.length; i++) {
        state.registers[writes[i][1]] = writes[i][2];
      }
      this.writeChip(bus, {frame: state.frame, writes: writes});
      state.frame++;
    }
  } // runFirmware

  /**
   * ★ The firmware's sound for a game that has just opened the bus `game`:
   * the machine as a key on the title leaves it — the program's envelopes,
   * no tune, the three rests (`$3588`).
   */
  openGame() {
    this.gameState = null;
    if (!this.getTitleTune()) {
      return;
    }
    var sound = new TitleTune(this.tuneData);
    sound.startGame();
    // `heard`: the screens whose sounds the firmware has not been given
    // yet; `base`: where the first of them is on the game's clock and in
    // the firmware's hundredths
    this.gameState = {sound: sound, frame: 0, count: 0, registers: new Int16Array(14).fill(-1),
                      fresh: false, anchor: false, anchorFrame: 0, last: 0, heard: [], base: null};
  } // openGame

  /**
   * ★ What a screen of the worker sounds like: the blocks the game gave to
   * `SOUND QUEUE` since the screen before wait here for the firmware's next
   * hundredth of a second ({@link AudioManager#playGame}).
   * @param {Object} data - The worker's `frame`.
   */
  hearFrame(data) {
    var state = this.gameState;
    if (!state || !data.sounds || !data.sounds.length) {
      return;
    }
    state.heard.push({clock: data.clock, sounds: data.sounds});
  } // hearFrame

  /**
   * ★ The game's sound up to now: every hundredth of a second of the
   * machine that has come due by the model's time is run — three interrupts
   * of the firmware's sound manager — and its writes go to the chip of the
   * bus `game`. The sounds of the screens that have come since go to the
   * firmware first, in their order: the first of them with the first
   * hundredth, ? those after it as far behind as their screens are on the
   * game's clock — the finale's tones come 27 ms apart and must not be
   * given to the firmware at once, each would cut off the one before. A
   * model that was not called for a while (a pause, a hidden tab) goes on
   * from where the firmware is — nothing is caught up.
   * @param {number} now - The model's time, in ms.
   */
  playGame(now) {
    var state = this.gameState;
    if (!state) {
      return;
    }
    // screens the loop has missed (it stood while the worker went on):
    // only what the last quarter of a second made is still played
    var heard = state.heard;
    while (heard.length > 1 && heard[heard.length-1].clock-heard[0].clock > AudioManager.TUNE_GAP_MS) {
      heard.shift();
      state.base = null;
    }
    this.runFirmware('game', state, state.sound, now, AudioManager.feedGame);
  } // playGame

  /**
   * The sounds the firmware of a game is to be given before its next
   * hundredth of a second.
   * @param {Object} state - The game's state of {@link AudioManager#openGame}.
   */
  static feedGame(state) {
    var frameMs = TitleTune.FRAME_US/1000;
    while (state.heard.length) {
      var screen = state.heard[0];
      if (state.base === null || typeof screen.clock !== 'number') {
        state.base = {clock: screen.clock, frame: state.frame};
      }
      var behind = typeof screen.clock === 'number' ? Math.round((screen.clock-state.base.clock)/frameMs) : 0;
      if (state.base.frame+behind > state.frame) {
        return;
      }
      state.heard.shift();
      for (var i = 0; i < screen.sounds.length; i++) {
        state.sound.queueBlock(screen.sounds[i][0], screen.sounds[i][1]);
      }
    }
    state.base = null;
  } // feedGame

  /**
   * The title tune out of data/cpc/sound.json, once the file has arrived.
   * @returns {TitleTune|null}
   */
  getTitleTune() {
    if (this.titleTune === null) {
      // not kept while there is none: the next model may have it from the
      // server (R-062)
      var model = this.app.model;
      var sound = model && model.loadDataFile ? model.loadDataFile('cpc/sound') : Tool.loadDataFile('cpc/sound');
      this.tuneData = sound && sound.segments ? sound : null;
      this.titleTune = this.tuneData ? new TitleTune(sound) : null;
    }
    return this.titleTune;
  } // getTitleTune

  /**
   * A duration in microseconds of the machine as a pulse length in samples.
   * @param {number} sampleRate - The audio context sample rate.
   * @param {number} us - Duration in microseconds.
   * @returns {number} The pulse length in samples.
   */
  static pulse(sampleRate, us) {
    return Math.ceil(sampleRate*us/1000000);
  } // pulse

  /**
   * How long pulse data play, in ms, **as they sound**: the pulse lengths
   * rounded to whole samples play longer than the tape's own time, and a
   * fallback timer has to count with that.
   * @param {Object} audioData - svision pulse data.
   * @param {number} sampleRate - The audio context sample rate.
   * @returns {number} Milliseconds.
   */
  static duration(audioData, sampleRate) {
    var samples = 0;
    for (var i = 0; i < audioData.pulses.length; i++) {
      samples += audioData.fragments[audioData.pulses[i]];
    }
    return Math.round(samples*1000/sampleRate);
  } // duration

  /**
   * How long a sound of the sound source plays, in ms; see
   * {@link AudioManager.duration}.
   * @param {string} sound - The name of the sound.
   * @returns {number} Milliseconds, 0 when nobody knows the sound.
   */
  soundMs(sound) {
    var sampleRate = this.getSampleRate();
    var audioData = this.soundSource ? this.soundSource(sound, sampleRate, 1, false) : false;
    return audioData ? AudioManager.duration(audioData, sampleRate) : 0;
  } // soundMs

  createAudioHandler(bus, options) {
    var audioHandler = false;
    var volume = this.volumeLevel(this.volume.sounds);

    if (options.audioSilentHandler != 'disable' && volume == 0.0) {
      return new AudioSilentHandler(this.app);
    }

    if (this.unsupportedAudioBus == false) {
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioBus', false);
    }

    if (bus == 'sounds' || bus == 'game') {
      // the chip in a worklet: no fallback, a browser without AudioWorklet
      // stays silent
      if (this.unsupportedAudioBus !== false) {
        if (this.unsupportedAudioBus == 'AudioChipHandler') {
          this.unsupportedAudioBus = 'AudioWorkletHandler';
        }
        return new AudioSilentHandler(this.app);
      }
      Object.assign(options, AudioManager.CHIP_OPTIONS);
      var chipHandler = new AudioChipHandler(this.app);
      chipHandler.setBusVolume(volume);
      return chipHandler;
    }

    switch (this.unsupportedAudioBus) {
      case false:
        audioHandler = new AudioWorkletHandler(this.app);
        break;
      case 'AudioWorkletHandler':
        Tool.writeCookie('unsupportedAudioBus', 'AudioWorkletHandler');
        audioHandler = new AudioScriptProcessorHandler(this.app);
        break;
      default:
        Tool.writeCookie('unsupportedAudioBus', 'AudioScriptProcessorHandler');
        audioHandler = new AudioSilentHandler(this.app);
        break;
    }

    if (bus in this.restartSounds) {
      this.app.model.sendEvent(1, {id: 'playSound', bus: bus, sound: this.restartSounds[bus].sound, options: this.restartSounds[bus].options});
    }

    return audioHandler;
  } // createAudioHandler

  audioData(bus, sound, options) {
    var data = super.audioData(bus, sound, options);
    if (data !== false) {
      return data;
    }

    if (bus == 'sounds' && sound == 'volumeSample') {
      return this.volumeSample();
    }
    if (this.soundSource) {
      return this.soundSource(sound, this.getSampleRate(), this.volumeLevel(this.volume.sounds), options);
    }
    return false;
  } // audioData

  /**
   * The sample of the SOUNDS dialog: ★ the beginning of the original's
   * title tune — `SAMPLE_FRAMES` hundredths of a second of the player
   * `$A49C` under the firmware (titleTune.js), then the three rests the
   * original ends the tune with (`$3588`). Without data/cpc/sound.json a
   * plain note of the chip for a second.
   * @returns {Object} A script of the chip: `{script: [[[µs, register, value], …], …]}`.
   */
  volumeSample() {
    var tune = this.getTitleTune();
    if (tune) {
      // a tune of its own: the one the title plays is not touched
      return {script: new TitleTune(this.tuneData).script(AudioManager.SAMPLE_FRAMES, true)};
    }
    var frames = [];
    for (var f = 0; f < 100; f++) {
      frames.push([]);
    }
    // channel A at 440 Hz
    frames[0].push([0, 0, 0x8E], [0, 1, 0x00], [0, 7, 0x3E], [0, 8, 0x0F]);
    frames.push([[0, 8, 0x00], [0, 7, 0x3F]]);
    return {script: frames};
  } // volumeSample

  /**
   * A slider moved while its bus is open (the volume dialog): the bus gets
   * the level again.
   * @param {string} bus - The bus whose level may have changed.
   */
  refreshVolume(bus) {
    var handler = this.buses[bus];
    if (handler && typeof handler.setBusVolume === 'function') {
      handler.setBusVolume(this.volumeLevel(this.volume.sounds));
    }
  } // refreshVolume

  volumeLevel(volume) {
    var levels = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29];
    return levels[volume];
  } // volumeLevel

} // AudioManager

/** ★ the clock of the AY-3-8912 on the CPC, in Hz */
AudioManager.AY_CLOCK = 1000000;
