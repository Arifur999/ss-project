import { describe, expect, it } from 'vitest'
import { GUIDELINE_VIDEOS, PLAYLIST_URL, VIDEO_ID, embedUrl, thumbnailUrl, watchUrl } from './guidelineVideos'

/**
 * A mistyped video id does not throw. It renders a grey box and a player that
 * will not start, and nobody finds out until a customer says the page is
 * broken. These are the checks that turn that into a red test.
 */
describe('the video list', () => {
  it('gives every entry a well-formed YouTube id', () => {
    for (const video of GUIDELINE_VIDEOS) {
      expect(VIDEO_ID.test(video.id), `${video.title} has id "${video.id}"`).toBe(true)
    }
  })

  it('has no duplicate ids', () => {
    // Two cards playing the same video is a copy-paste slip, and on a page of
    // near-identical rows it is invisible by eye.
    const ids = GUIDELINE_VIDEOS.map(video => video.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  /**
   * And no two cards saying the same thing either.
   *
   * Tutorial 02 was uploaded to YouTube twice under one title. Both ids are
   * real and distinct, so the id check above would have passed them happily
   * and the page would have shown the same lesson twice - which reads as a
   * fault in the page rather than a double upload. The rule is: one card per
   * lesson.
   */
  it('has no two cards with the same name, in either language', () => {
    const english = GUIDELINE_VIDEOS.map(video => video.title.trim().toLowerCase())
    const bangla = GUIDELINE_VIDEOS.map(video => video.titleBn.trim())

    const twice = (list: string[]) => list.filter((value, index) => list.indexOf(value) !== index)
    expect(twice(english), 'an English title appears twice').toEqual([])
    expect(twice(bangla), 'a Bangla title appears twice').toEqual([])
  })

  it('names every video in both languages', () => {
    // The page is bilingual; an entry with no Bangla title would fall back to
    // nothing and show an untitled card.
    for (const video of GUIDELINE_VIDEOS) {
      expect(video.title.trim(), `${video.id} has no English title`).not.toBe('')
      expect(video.titleBn.trim(), `${video.id} has no Bangla title`).not.toBe('')
    }
  })

  /**
   * The long one leads. Somebody who has just bought the software wants to
   * see what they have bought before they want lesson four, and the numbered
   * ones are in recorded order behind it.
   */
  it('opens with the full guide, then runs in order', () => {
    expect(GUIDELINE_VIDEOS[0].title).toMatch(/full guide/i)

    const numbered = GUIDELINE_VIDEOS.slice(1).map(video => Number(video.title.slice(0, 2)))
    expect(numbered).toEqual([...numbered].sort((a, b) => a - b))
    expect(numbered.every(Number.isFinite), 'a lesson after the first is unnumbered').toBe(true)
  })

  /**
   * Both languages carry the same lesson number. A card that said 09 in
   * English and ১০ in Bangla would send two readers to different videos.
   */
  it('numbers each lesson the same in both languages', () => {
    const BN = '০১২৩৪৫৬৭৮৯'
    for (const video of GUIDELINE_VIDEOS.slice(1)) {
      const english = video.title.slice(0, 2)
      const bangla = [...video.titleBn.slice(0, 2)].map(digit => String(BN.indexOf(digit))).join('')
      expect(bangla, `${video.title} is numbered differently in Bangla`).toBe(english)
    }
  })

  it('links the playlist these came from', () => {
    expect(PLAYLIST_URL).toContain('list=PLTd0WCOjFStc')
  })
})

describe('the urls', () => {
  it('points the thumbnail at hqdefault, which every video has', () => {
    // maxresdefault only exists above 720p and 404s silently otherwise, which
    // would leave some cards blank.
    expect(thumbnailUrl('nbCstT2mxV8')).toBe('https://i.ytimg.com/vi/nbCstT2mxV8/hqdefault.jpg')
  })

  it('embeds through the no-cookie host, and autoplays', () => {
    const url = embedUrl('nbCstT2mxV8')
    expect(url).toContain('youtube-nocookie.com/embed/nbCstT2mxV8')
    // The click that built the frame was the request to watch; a second click
    // on YouTube's own play button is the same card, worse.
    expect(url).toContain('autoplay=1')
    expect(url).toContain('rel=0')
  })

  it('links out to the normal watch page', () => {
    expect(watchUrl('nbCstT2mxV8')).toBe('https://www.youtube.com/watch?v=nbCstT2mxV8')
  })

  it('builds every url in the list without producing a broken one', () => {
    for (const video of GUIDELINE_VIDEOS) {
      expect(thumbnailUrl(video.id)).toContain(video.id)
      expect(embedUrl(video.id)).toContain(video.id)
      expect(watchUrl(video.id)).toContain(video.id)
    }
  })
})
