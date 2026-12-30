// Video stories carousel: one object per video, nothing else is shown on the cards.
//
// !! DEMO CONTENT !! The five clips in /public/stories are free stock videos (Mixkit licence) used so
// the section can be shown in design reviews. Replace them with real customer reels before launch:
// drop your files into /public/stories and point `video` at them (or use `youtube: 'VIDEO_ID'`).
// Emptying this array removes the whole section.
export const TESTIMONIALS = [
  { id: 'story-1', video: '/stories/story-1.mp4' },
  { id: 'story-2', video: '/stories/story-2.mp4' },
  { id: 'story-3', video: '/stories/story-3.mp4' },
  { id: 'story-4', video: '/stories/story-4.mp4' },
  { id: 'story-5', video: '/stories/story-5.mp4' },
  // Same five clips repeated so the carousel can be reviewed with ten videos. Remove these when real reels arrive.
  { id: 'story-6', video: '/stories/story-1.mp4' },
  { id: 'story-7', video: '/stories/story-2.mp4' },
  { id: 'story-8', video: '/stories/story-3.mp4' },
  { id: 'story-9', video: '/stories/story-4.mp4' },
  { id: 'story-10', video: '/stories/story-5.mp4' },
]
