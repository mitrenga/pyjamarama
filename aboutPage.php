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
            '<p>Pyjamarama was written in 1984 for the ZX Spectrum 48K by Chris Hinsley and published by '.
            'Mikro-Gen.</p>',
        ],
        [
          'heading' => 'This remake',
          'html' =>
            '<p>This is a faithful remake, rewritten for the web browser rather than emulated, and checked against '.
            'the running original byte for byte. It is a work in progress.</p>'.
            '<p>It runs directly in your browser — nothing to install, nothing to download. Keyboard '.
            '(keys of your own choice), touch controls and gamepads are supported.</p>'.$this->installNote(),
        ],
      ],
      'links' => [],
      'footer' =>
        '<p>An unofficial fan remake. The original game and its artwork belong to their respective owners.</p>',
    ];
  } // aboutData

} // AboutPage
