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
 * (svision `CPCSoundManager` under titleTune.js). It plays **prepared
 * scripts of the chip** (the operator, 2026-12-26, as Three Weeks in
 * Paradise), a frame of the script a hundredth of a second of the
 * machine, each made once and kept ({@link AudioManager#tuneScript}):
 *
 * - `titleTune`: ★ a round of the title's tune (1 760 calls of the player,
 *   35.1 s) as the firmware writes it, played over and over on the title
 *   and through the demo and once at the end of LOAD TAPE. ★ Every round
 *   leaves the chip the same; only the first hundredth of the first round
 *   gets to it by other writes. A model that hands the tune over
 *   ({@link AudioManager#carryTune}) leaves the bus open and the model
 *   after it ({@link AudioManager#takeTune}) starts nothing — the chip's
 *   worklet plays on by itself
 * - `volumeSample`, the sample of the SOUNDS dialog: the tune's beginning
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
 * (`frame.sounds`). ? What is heard is **prepared** (the operator,
 * 2026-12-26, as Three Weeks in Paradise): {@link AudioManager#blockSound}
 * has the firmware's model (titleTune.js without its player, svision
 * `CPCSoundManager`) play a block once, by itself, and keeps what it wrote
 * to the chip a hundredth of a second after another — under the block's
 * address and bytes, for all the games to come. {@link AudioManager#hearFrame}
 * keeps a screen's blocks and {@link AudioManager#playGame}, called from
 * the model's loop, starts them with the hundredths that have come due and
 * **mixes the prepared writes into the chip's stream**. ★ The blocks of the
 * game play in three channels at once and each flushes its own: a prepared
 * sound is the writes of its channel alone — its tone, its volume, its two
 * bits of the mixer, the noise — and a new sound of a channel takes the
 * place of the one playing there, so the stream is what the firmware
 * itself would write (the chip's registers a hundredth after another, held
 * against it by tools/cpc/runapp.mjs). ★ Nothing waits for a sound: the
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
  /** a model's loop that stood this long (a pause, a hidden tab) does not catch the game's sound up, in ms */
  static get TUNE_GAP_MS() { return 250; }

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the title tune (titleTune.js), built when data/cpc/sound.json is there
    this.titleTune = null;
    this.tuneData = null;
    // the prepared scripts of the bus `sounds` by name: {script, ms}
    this.scripts = {};
    // the model that comes next takes the tune over (carryTune)
    this.tuneCarried = false;
    // the sound of a game (openGame): {frame, anchor, active, mixer, …}, or null
    this.gameState = null;
    // the prepared sounds of the game by the block's address and bytes
    // (blockSound), and the chip as a game finds it (gameStart)
    this.blocks = {};
    this.chipStart = null;
    // the one slider, out of its cookie (the volume dialog writes it); 5 the
    // first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    // who knows the sounds this manager does not: the tape loading while it
    // runs (see the class comment), otherwise null
    this.soundSource = null;
  } // constructor

  /**
   * The model that comes next goes on with the tune (the title → the demo
   * → the title): the model that says so leaves the bus `sounds` open.
   */
  carryTune() {
    this.tuneCarried = true;
  } // carryTune

  /**
   * A model takes over the tune the model before it has left playing.
   * @returns {boolean} True when the tune plays on: nothing is to be started.
   */
  takeTune() {
    var carried = this.tuneCarried && ('sounds' in this.buses);
    this.tuneCarried = false;
    return carried;
  } // takeTune

  /**
   * A sound of the bus `sounds` as a script of the chip, made once:
   * `titleTune` (★ a round of the title's tune — the player `$A49C` under
   * the firmware from `$A465` on, `ROUND_FRAMES` hundredths of a second)
   * and `volumeSample` (its beginning, then the three rests the original
   * ends the tune with, `$3588`).
   * @param {string} sound - The name.
   * @returns {Object|boolean} `{script, ms}`, or false without data/cpc/sound.json.
   */
  tuneScript(sound) {
    if (!(sound in this.scripts)) {
      if (!this.getTitleTune()) {
        return false;
      }
      // a firmware of its own: the game's is not touched
      var tune = new TitleTune(this.tuneData);
      var frames = sound == 'titleTune' ? tune.script(TitleTune.ROUND_FRAMES, false)
                                        : tune.script(AudioManager.SAMPLE_FRAMES, true);
      this.scripts[sound] = {script: frames, ms: frames.length*TitleTune.FRAME_US/1000};
    }
    return this.scripts[sound];
  } // tuneScript

  /**
   * How long a script of the bus `sounds` plays.
   * @param {string} sound - `titleTune` or `volumeSample`.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tuneMs(sound) {
    var script = this.tuneScript(sound);
    return script ? script.ms : 0;
  } // tuneMs

  /**
   * ★ The chip as a game finds it: a key on the title has taken the tune's
   * ticker off and queued the three rests (`$3588`) — the registers when
   * those have run out, made once.
   * @returns {Array|null} `[register, value]` each, the mixer first; null without the data.
   */
  gameStart() {
    if (!this.chipStart && this.getTitleTune()) {
      var registers = AudioManager.settled(new TitleTune(this.tuneData));
      // the mixer first, the volumes last
      this.chipStart = [7, 0, 1, 2, 3, 4, 5, 6, 11, 12, 13, 8, 9, 10]
        .filter((register) => registers[register] >= 0)
        .map((register) => [register, registers[register]]);
    }
    return this.chipStart;
  } // gameStart

  /**
   * The firmware of a game with nothing left to play: the three rests of
   * the title's key have run out (they take two seconds).
   * @param {TitleTune} firmware - A firmware of its own.
   * @returns {Int16Array} The chip's registers, -1 for one never written.
   */
  static settled(firmware) {
    var registers = new Int16Array(14).fill(-1);
    firmware.startGame();
    for (var n = 0; n < AudioManager.SETTLE_FRAMES; n++) {
      var writes = firmware.frame();
      for (var i = 0; i < writes.length; i++) {
        registers[writes[i][0]] = writes[i][1];
      }
    }
    return registers;
  } // settled

  /**
   * ? A sound of the game, prepared: what the firmware writes to the chip
   * for a block of `SOUND QUEUE` played by itself — at the call
   * (`immediate`) and then a hundredth of a second after another
   * (`frames`), until the channel has nothing left to play. Made once
   * and kept under the block's address and bytes (the finale writes its
   * tone into its block: every tone is a sound of its own). ★ Only the
   * writes of the block's own channels are kept — the tone, the volume,
   * the noise, the envelope's registers and the mixer, of which only the
   * channels' bits count (`mask`).
   * @param {number} address - Where the block is in the original's memory.
   * @param {Array|Uint8Array} bytes - Its nine bytes.
   * @returns {Object|boolean} `{immediate, frames, channels, mask}`, or false without the data.
   */
  blockSound(address, bytes) {
    var name = address.toString(16)+':'+Array.prototype.map.call(bytes, (byte) => ('0'+byte.toString(16)).slice(-2)).join('');
    if (!(name in this.blocks)) {
      if (!this.getTitleTune()) {
        return false;
      }
      var firmware = new TitleTune(this.tuneData);
      AudioManager.settled(firmware);
      var channels = [0, 1, 2].filter((channel) => bytes[0] & (1 << channel));
      var mask = channels.reduce((bits, channel) => bits | (1 << channel) | (8 << channel), 0);
      var own = (write) => write[0] == 6 || write[0] == 7 || write[0] > 10
                           || channels.includes(write[0]-8) || (write[0] < 6 && channels.includes(write[0] >> 1));
      firmware.queueBlock(address, bytes);
      var immediate = firmware.writes.filter(own);
      firmware.writes = [];
      var frames = [];
      do {
        frames.push(firmware.frame().filter(own));
      } while (firmware.sound.active != 0 && frames.length < AudioManager.SOUND_FRAMES);
      frames.push(firmware.frame().filter(own));
      while (frames.length && !frames[frames.length-1].length) {
        frames.pop();
      }
      this.blocks[name] = {immediate: immediate, frames: frames, channels: channels, mask: mask};
    }
    return this.blocks[name];
  } // blockSound

  /**
   * ★ The sound of a game that has just opened the bus `game`: the chip
   * as a key on the title leaves it, no sound playing.
   */
  openGame() {
    this.gameState = null;
    var start = this.gameStart();
    if (!start) {
      return;
    }
    // `heard`: the screens whose sounds have not been started yet; `base`:
    // where the first of them is on the game's clock and in the stream's
    // hundredths; `active`: the prepared sound playing in each channel
    // ({sound, at}) and `mixer` the chip's register 7 as the stream has it
    this.gameState = {frame: 0, count: 0, fresh: true, mixer: 0x3F,
                      active: [null, null, null],
                      anchor: false, anchorFrame: 0, last: 0, heard: [], base: null};
  } // openGame

  /**
   * ★ What a screen of the worker sounds like: the blocks the game gave to
   * `SOUND QUEUE` since the screen before wait here for the stream's next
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
   * machine that has come due by the model's time goes to the chip of the
   * bus `game` — the prepared sounds playing in the three channels, each
   * its next hundredth. The sounds of the screens that have come since are
   * started first, in their order: the first of them with the first
   * hundredth, ? those after it as far behind as their screens are on the
   * game's clock — the finale's tones come 27 ms apart and must not be
   * started at once, each would cut off the one before. A model that was
   * not called for a while (a pause, a hidden tab) goes on from where the
   * sounds are — nothing is caught up.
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
    var frameMs = TitleTune.FRAME_US/1000;
    if (state.anchor === false || now-state.last > AudioManager.TUNE_GAP_MS) {
      state.anchor = now;
      state.anchorFrame = state.frame;
    }
    state.last = now;
    var due = state.anchorFrame+Math.floor((now-state.anchor)/frameMs)+1;
    while (state.frame < due) {
      var writes = [];
      var i;
      if (state.fresh) {
        state.fresh = false;
        var start = this.gameStart();
        for (i = 0; i < start.length; i++) {
          AudioManager.mix(state, writes, start[i], 0x3F);
        }
      }
      this.feedGame(state, writes);
      for (var channel = 0; channel < 3; channel++) {
        var playing = state.active[channel];
        if (!playing) {
          continue;
        }
        var frame = playing.sound.frames[playing.at++];
        for (i = 0; i < frame.length; i++) {
          AudioManager.mix(state, writes, frame[i], playing.sound.mask);
        }
        if (playing.at >= playing.sound.frames.length) {
          state.active[channel] = null;
        }
      }
      state.count++;
      this.writeChip('game', {frame: state.frame, writes: writes});
      state.frame++;
    }
  } // playGame

  /**
   * A prepared write into a hundredth of the stream: of the mixer only the
   * bits of the sound's own channels, the others stay as the stream has them.
   * @param {Object} state - The game's state of {@link AudioManager#openGame}.
   * @param {Array} writes - The hundredth's writes, `[0, register, value]`.
   * @param {Array} write - `[register, value]`.
   * @param {number} mask - The bits of the mixer that are the sound's.
   */
  static mix(state, writes, write, mask) {
    var value = write[1];
    if (write[0] == 7) {
      value = (state.mixer & ~mask) | (value & mask);
      state.mixer = value;
    }
    writes.push([0, write[0], value]);
  } // mix

  /**
   * The sounds to be started before the stream's next hundredth of a
   * second: what the firmware writes at the call goes into that hundredth
   * (★ even of a block that the next one of the same screen flushes), and
   * the sound takes its channels.
   * @param {Object} state - The game's state of {@link AudioManager#openGame}.
   * @param {Array} writes - The hundredth's writes.
   */
  feedGame(state, writes) {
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
        var sound = this.blockSound(screen.sounds[i][0], screen.sounds[i][1]);
        if (!sound) {
          continue;
        }
        var n;
        for (n = 0; n < sound.immediate.length; n++) {
          AudioManager.mix(state, writes, sound.immediate[n], sound.mask);
        }
        for (n = 0; n < sound.channels.length; n++) {
          state.active[sound.channels[n]] = null;
        }
        if (sound.frames.length && sound.channels.length) {
          state.active[sound.channels[0]] = {sound: sound, at: 0};
        }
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
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
    }

    if (bus == 'sounds' || bus == 'game') {
      // the chip in a worklet: no fallback, a browser without AudioWorklet
      // stays silent
      // ★ the chip that did not come up (its files, its worklet) is silent
      // for this session only: it says nothing about AudioWorklet, so it is
      // not what the other buses go by, and no cookie remembers it
      if (this.unsupportedAudioBus == 'AudioChipHandler') {
        this.chipFailed = true;
        this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
      }
      if (this.chipFailed || this.unsupportedAudioBus !== false) {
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
        Tool.writeCookie('unsupportedAudioHandler', 'AudioWorkletHandler');
        audioHandler = new AudioScriptProcessorHandler(this.app);
        break;
      default:
        Tool.writeCookie('unsupportedAudioHandler', 'AudioScriptProcessorHandler');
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

    if (bus == 'sounds' && sound == 'titleTune') {
      return this.tuneScript(sound);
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
    var script = this.tuneScript('volumeSample');
    if (script) {
      return script;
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
/** hundredths of a second after which the three rests of the title's key have run out (they take 200) */
AudioManager.SETTLE_FRAMES = 250;
/** the longest prepared sound, in hundredths of a second (the game's longest takes 336) */
AudioManager.SOUND_FRAMES = 6000;
