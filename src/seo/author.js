// src/seo/author.js
//
// The one named author for build-time pages (guides, FAQ pages, /about).
// Owner chose the byline name and photo on 2026-12-20. Bio facts mirror the
// "Who makes this" section of public/about.html; change both together.

const AUTHOR = {
  name: 'Dennis J.',
  url: 'https://deftbrain.com/about#author',
  image: 'https://deftbrain.com/dennis-j.jpg',
};

// Schema.org Person, as a JSON string for embedding in ld+json blocks.
const authorJsonLd = () => JSON.stringify({ '@type': 'Person', name: AUTHOR.name, url: AUTHOR.url, image: AUTHOR.image });

// "By Dennis J." with a link to the author section on /about.
const bylineHTML = () => `By <a href="/about#author" rel="author">${AUTHOR.name}</a>`;

module.exports = { AUTHOR, authorJsonLd, bylineHTML };
