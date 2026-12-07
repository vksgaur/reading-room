import fs from 'node:fs/promises';
import path from 'node:path';
import Parser from 'rss-parser';

const parser = new Parser({
  timeout: 15000,
  headers: { 'User-Agent': 'TheReadingRoom/1.0 (+personal-reader)' }
});

const FEEDS = [
  { name: 'Aeon', category: 'Essays', url: 'https://aeon.co/feed.rss' },
  { name: 'Longreads', category: 'Longform', url: 'https://longreads.com/feed/' },
  { name: 'The Public Domain Review', category: 'History & Art', url: 'https://publicdomainreview.org/rss.xml' },
  { name: 'The Guardian Long Read', category: 'Longform', url: 'https://www.theguardian.com/news/series/the-long-read/rss' },
  { name: 'JSTOR Daily', category: 'Culture', url: 'https://daily.jstor.org/feed/' },
  { name: 'The Paris Review', category: 'Literature', url: 'https://www.theparisreview.org/blog/feed/' }
];

const MAX_ITEMS_PER_FEED = 5;
const TOTAL_ITEMS_LIMIT = 25;

function stripHtml(html = '') {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function toParagraphs(rawHtml = '') {
  // Preserve paragraph breaks when available; otherwise fall back to clean text
  const cleaned = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<img[^>]*>/gi, '');

  const matches = [...cleaned.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map(m => stripHtml(m[1]))
    .filter(p => p.length > 25);

  if (matches.length > 0) return matches;

  const fallback = stripHtml(cleaned);
  return fallback ? [fallback] : [];
}

function estimateReadTime(paragraphs) {
  const words = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 230));
}

async function run() {
  const articles = [];

  for (const source of FEEDS) {
    try {
      const feed = await parser.parseURL(source.url);
      const items = (feed.items || []).slice(0, MAX_ITEMS_PER_FEED);

      for (const item of items) {
        const rawContent = item['content:encoded'] || item.content || item.summary || '';
        const paragraphs = toParagraphs(rawContent);
        if (!item.title || paragraphs.length === 0) continue;

        articles.push({
          id: Buffer.from(item.link || item.title).toString('base64url').slice(0, 16),
          title: item.title.trim(),
          author: (item.creator || item.author || source.name).trim(),
          source: source.name,
          category: source.category,
          url: item.link || '',
          date: item.isoDate || item.pubDate || new Date().toISOString(),
          readTime: estimateReadTime(paragraphs),
          excerpt: paragraphs[0].slice(0, 180) + (paragraphs[0].length > 180 ? '…' : ''),
          content: paragraphs
        });
      }
      console.log(`Fetched ${items.length} items from ${source.name}`);
    } catch (err) {
      console.warn(`Skipped ${source.name}: ${err.message}`);
    }
  }

  // Deduplicate by URL and sort newest first
  const seen = new Set();
  const unique = articles
    .filter(a => {
      const key = a.url || a.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, TOTAL_ITEMS_LIMIT);

  const output = {
    updatedAt: new Date().toISOString(),
    count: unique.length,
    items: unique
  };

  await fs.mkdir('data', { recursive: true });
  await fs.writeFile(
    path.join('data', 'feed.json'),
    JSON.stringify(output, null, 2),
    'utf8'
  );

  console.log(`Wrote ${unique.length} articles to data/feed.json`);
}

run();
