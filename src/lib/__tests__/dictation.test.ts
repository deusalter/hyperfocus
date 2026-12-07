import { splitDictation } from '../dictation'

describe('splitDictation', () => {
  it('makes one item per sentence, since a pause comes out as a full stop', () => {
    expect(splitDictation('Text Maya back. Look up dentist hours. Return the library books.')).toEqual([
      'Text Maya back',
      'Look up dentist hours',
      'Return the library books',
    ])
  })

  it('keeps a question mark and splits after it', () => {
    expect(splitDictation('Is the essay due Friday? Email the counselor')).toEqual([
      'Is the essay due Friday?',
      'Email the counselor',
    ])
  })

  it('carries on past abbreviations', () => {
    expect(splitDictation('Call Dr. Patel about the refill. Buy snacks, e.g. granola.')).toEqual([
      'Call Dr. Patel about the refill',
      'Buy snacks, e.g. granola',
    ])
  })

  it('leaves unpunctuated speech as one item', () => {
    expect(splitDictation('  figure out summer job thing ')).toEqual(['figure out summer job thing'])
  })

  it('ignores silence and stray punctuation', () => {
    expect(splitDictation('')).toEqual([])
    expect(splitDictation(' . ')).toEqual([])
  })
})
