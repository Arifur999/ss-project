import { describe, expect, it } from 'vitest'
import { countBetween, dailyBars, delta, greeting, periodWindow } from './overviewData'

const NOW = new Date(2026, 11, 2, 15, 30)
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString()
const nov = (day: number, hour = 12) => new Date(2026, 10, day, hour).toISOString()

describe('periodWindow', () => {
  it('today runs from midnight to midnight', () => {
    const { from, to } = periodWindow('today', NOW)
    expect(from).toEqual(new Date(2026, 11, 2))
    expect(to).toEqual(new Date(2026, 11, 3))
  })

  it('7 days is today and the six before it, with the previous 7 behind it', () => {
    const { from, prevFrom } = periodWindow('week', NOW)
    expect(from).toEqual(new Date(2026, 10, 26))
    expect(prevFrom).toEqual(new Date(2026, 10, 19))
  })

  it('this month starts on the 1st', () => {
    expect(periodWindow('month', NOW).from).toEqual(new Date(2026, 11, 1))
  })
})

describe('counting', () => {
  it('counts dates inside the window and nothing outside it', () => {
    const { from, to } = periodWindow('week', NOW)
    expect(countBetween([at(2), at(1), nov(26), nov(25), null, 'nonsense'], from, to)).toBe(3)
  })

  it('draws one bar a day, oldest first, today last', () => {
    const bars = dailyBars([at(2, 9), at(2, 14), at(1)], [at(2)], 3, NOW)
    expect(bars.map(bar => bar.label)).toEqual(['30', '1', '2'])
    expect(bars.map(bar => bar.signups)).toEqual([0, 1, 2])
    expect(bars.map(bar => bar.paid)).toEqual([0, 0, 1])
  })

  it('says the change with its sign', () => {
    expect(delta(17, 11)).toBe('+6')
    expect(delta(3, 5)).toBe('-2')
    expect(delta(4, 4)).toBe('0')
  })

  it('greets by the hour', () => {
    expect(greeting(new Date(2026, 11, 2, 9))).toBe('Good morning')
    expect(greeting(new Date(2026, 11, 2, 15))).toBe('Good afternoon')
    expect(greeting(new Date(2026, 11, 2, 20))).toBe('Good evening')
  })
})
