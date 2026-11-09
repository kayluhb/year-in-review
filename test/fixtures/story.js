// A synthetic story.json that matches fixtures/prs.js.
export const story = () => ({
  name: 'Octo Person',
  title: 'Engineer',
  projects: [
    {
      name: 'Gifts',
      summary: 'A gifting app for teams.',
      prs: ['acme/gifts#1', 'acme/gifts#2', 'acme/gifts#3'],
      isNew: true,
      featured: true,
      confirmed: true,
      highlights: [{ title: 'Kiosk mode', text: 'Walk-up picking at events.' }],
      impact: [
        { value: '590', label: 'people picked a gift', source: 'person' },
      ],
    },
    {
      name: 'Storefront',
      summary: 'Faster pages.',
      prs: ['acme/web#10', 'acme/web#11'],
      isNew: false,
      featured: true,
      confirmed: true,
    },
  ],
});
