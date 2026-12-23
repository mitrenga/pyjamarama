<?php

require_once 'app/svision/php/abstractAboutPage.php';

/**
 * The /about page: the story of the original Pyjamarama and of this remake.
 */
class AboutPage extends AbstractAboutPage {

  protected function aboutData() {
    return [
      'image' => 'images/cover.png',
      'sections' => [
        [
          'heading' => 'The original game (1984)',
          'html' =>
            '<p>Pyjamarama was developed and published <span style="white-space: nowrap">by Mikro-Gen</span> in 1984. It is the second game of the Wally '.
            'Week series, after Automania and before Everyone&rsquo;s a Wally, Herbert&rsquo;s Dummy Run and '.
            'Three Weeks in Paradise.</p>'.
            '<p>The game was designed and programmed by Chris Hinsley, who also created the character of Wally '.
            'Week; Graham Campbell worked with him on the ZX Spectrum version.</p>'.
            '<p>The ZX Spectrum and Commodore 64 versions were published <span style="white-space: nowrap">by Mikro-Gen</span> itself, the Amstrad CPC '.
            'version by Amsoft together with <span style="white-space: nowrap">Mikro-Gen</span>.</p>',
        ],
        [
          'heading' => 'This remake',
          'html' =>
            '<p>This is a faithful remake, rewritten for the web browser rather than emulated. It keeps the '.
            'physics of the original: every step, jump and collision behaves exactly as it did in 1984, and '.
            'each of them was checked against the original game as it runs.</p>'.
            '<p>One game holds three versions &mdash; ZX Spectrum, Commodore 64 and Amstrad CPC &mdash; and the '.
            'menu switches between them.</p>'.
            '<p>It runs directly in your browser — nothing to install, nothing to download. Keyboard '.
            '(keys of your own choice), touch controls and gamepads are supported.</p>'.$this->installNote(),
        ],
        [
          'heading' => 'Other games',
          'html' =>
            '<p>This remake is one of a growing collection of classic games from the 8-bit and 16-bit era '.
            '— ZX Spectrum, Commodore 64, arcade and more — rebuilt faithfully on the same library and '.
            'playable in your browser, free of charge. Browse the whole collection at '.
            '<a href="https://retrogames.free/" target="_blank" rel="noopener">retrogames.free</a>.</p>',
        ],
      ],
      'links' => [
        ['label' => 'Pyjamarama on Wikipedia', 'url' => 'https://en.wikipedia.org/wiki/Pyjamarama'],
        ['label' => 'Mikro-Gen on Wikipedia', 'url' => 'https://en.wikipedia.org/wiki/Mikro-Gen'],
        ['label' => 'Pyjamarama at World of Spectrum', 'url' => 'https://worldofspectrum.org/archive/software/games/pyjamarama-mikro-gen-ltd'],
      ],
      'footer' =>
        '<p>An unofficial fan remake. The original game and its artwork belong to their authors. '.
        'Remake source code is available on <a href="https://github.com/mitrenga/pyjamarama" target="_blank" rel="noopener">GitHub</a> '.
        'under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.</p>',
    ];
  } // aboutData

} // AboutPage
