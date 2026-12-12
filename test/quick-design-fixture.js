export const quickDesignFixture = {
  title: 'MacBook for everyday ideas',
  caption: 'Make space for inspiration.',
  tags: ['MacBook'],
  style: {
    motif: 'notebook', background: '#faf7ef', ink: '#123254', accent: '#f9e572',
    secondary: '#d6ebaf', muted: '#98aebd', titleFont: 'STKaiti',
    artwork: 'Hand-painted watercolor on cream paper with a silver MacBook',
  },
  pages: [
    {
      kind: 'cover', title: 'MacBook\nEveryday ideas', kicker: 'An inspiration notebook',
      blocks: [{heading: '', body: 'Study · Work · Create', imageBrief: ''}],
      imageBrief: 'Silver MacBook, coffee, notebook, and plants',
      footer: 'Open the screen and let ideas take shape.', sourceIds: [],
    },
    {
      kind: 'content', title: 'Three reasons\nto like it', kicker: '',
      blocks: [
        {heading: 'Simple by design', body: 'A clean look that fits your desk.', imageBrief: 'Silver laptop and a small plant'},
        {heading: 'Room to focus', body: 'Draft plans and notes at your own pace.', imageBrief: 'Silver MacBook with an open document'},
        {heading: 'Catch an idea', body: 'Capture ideas in words or sketches.', imageBrief: 'MacBook and sketchbook'},
      ],
      imageBrief: '', footer: '', sourceIds: [],
    },
    {
      kind: 'summary', title: 'Make time\nfor ideas', kicker: 'Find a rhythm that works for you',
      blocks: [
        {heading: 'Study', body: 'Organize your notes for later.', imageBrief: 'MacBook and open notebook'},
        {heading: 'Work', body: 'Sort ideas and check off tasks.', imageBrief: 'MacBook and task list'},
        {heading: 'Create', body: 'Sketch a thought and build on it.', imageBrief: 'MacBook and watercolor paper'},
      ],
      imageBrief: '', footer: 'Start the next idea with MacBook.', sourceIds: [],
    },
  ],
};
