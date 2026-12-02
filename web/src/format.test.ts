import { describe, expect, it } from 'vitest'
import { axisNumber, count, money, percent, roundParts, signedCount, signedPoints, unitMoney } from './format'

describe('shared number format', () => {
  it('shows counts as whole numbers and tiny positives as <1', () => {
    expect(count(1593.07)).toBe('1,593')
    expect(count(46.5)).toBe('47')
    expect(count(0.3)).toBe('<1')
    expect(count(0)).toBe('0')
    expect(count(null)).toBe('—')
    expect(signedCount(-12469.9)).toBe('−12,470')
    expect(signedCount(0.2)).toBe('+<1')
  })
  it('uses one decimal for shares and fixed decimals for money', () => {
    expect(percent(0.43179)).toBe('43.2%')
    expect(signedPoints(0.03947)).toBe('+3.9 pp')
    expect(money(584.5)).toBe('$584.50')
    expect(unitMoney(0.04687289)).toBe('$0.0469')
  })
  it('writes full axis numbers, never compact or exponential', () => {
    expect(axisNumber(1500)).toBe('1,500')
    expect(axisNumber(1_250_000)).toBe('1,250,000')
    expect(axisNumber(0.25)).toBe('0.25')
  })
  it('rounds parts so they add up to the rounded total', () => {
    const parts = roundParts([449.97, 46.23, 1096.86])
    expect(parts).toEqual([450, 46, 1097])
    expect(parts.reduce((a, b) => a + b)).toBe(Math.round(449.97 + 46.23 + 1096.86))
    expect(roundParts([0.4, 0.4, 0.4]).reduce((a, b) => a + b)).toBe(1)
  })
})

describe('spelled-out labels', () => {
  it('replaces the ITN abbreviation with the full words', async () => {
    const { spellOut } = await import('./format')
    expect(spellOut('ITN 60% · 2,000 days')).toBe('Insecticide-treated nets 60% · 2,000 days')
    expect(spellOut('Untreated nets 60%')).toBe('Untreated nets 60%')
  })
})
