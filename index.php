<?php
  $appName = 'PYJAMARAMA';
  $appDescription = 'Play Pyjamarama online for free in your browser. Faithful remake of the 1984 ZX Spectrum 48K game by Chris Hinsley, no download required.';
  $appPrefix = 'pj';
  // one game, three versions (R-065): the first is the default, the player's
  // choice is in the cookie pjPlatform
  $appPlatforms = ['zx', 'c64', 'cpc'];
  $appNoscript =
    '<h1>Pyjamarama</h1>'.
    '<p>Pyjamarama is a 1984 ZX Spectrum 48K game by Chris Hinsley, published by Mikro-Gen.</p>'.
    '<p>This is a faithful remake that runs directly in your web browser. '.
    'There is nothing to install and nothing to download — just open the page and play. '.
    'Please enable JavaScript to start the game.</p>'.
    '<p><a href="about">More about Pyjamarama and this remake</a></p>';
  $appOpenGraph = [
    'image' => 'images/poster.png',
  ];
  $appJsonLd = [
    'genre' => 'Adventure',
    'isBasedOn' => [
      '@type' => 'VideoGame',
      'name' => 'Pyjamarama',
      'author' => [
        ['@type' => 'Person', 'name' => 'Chris Hinsley'],
      ],
      'publisher' => ['@type' => 'Organization', 'name' => 'Mikro-Gen'],
      'datePublished' => '1984',
      'gamePlatform' => 'ZX Spectrum 48K',
    ],
  ];
  require_once 'config/config.php';
  require_once 'app/svision/php/main.php';
