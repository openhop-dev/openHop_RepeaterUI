import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import VolatileMetricsBadge from '@/components/ui/VolatileMetricsBadge.vue'

describe('VolatileMetricsBadge', () => {
  it('is shown when volatile is true', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: true, since: null } })
    expect(w.find('[data-testid="volatile-metrics-badge"]').exists()).toBe(true)
    expect(w.text()).toContain('Volatile metrics')
  })

  it('is absent when volatile is false', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: false, since: 1700000000 } })
    expect(w.find('[data-testid="volatile-metrics-badge"]').exists()).toBe(false)
  })

  it('tooltip includes the date when since is set', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: true, since: 1700000000 } })
    const title = w.get('[data-testid="volatile-metrics-badge"]').attributes('title')
    expect(title).toMatch(/^Stored in RAM, lost on restart\. Data since \d{2}\/\d{2} \d{2}:\d{2}\.$/)
  })

  it('tooltip omits the date when since is null', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: true, since: null } })
    const title = w.get('[data-testid="volatile-metrics-badge"]').attributes('title')
    expect(title).toBe('Stored in RAM, lost on restart.')
  })
})

describe('VolatileMetricsBadge dot variant', () => {
  it('renders only a dot with the tooltip when volatile', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: true, since: null, variant: 'dot' } })
    expect(w.find('[data-testid="volatile-metrics-dot"]').exists()).toBe(true)
    expect(w.find('[data-testid="volatile-metrics-badge"]').exists()).toBe(false)
    expect(w.get('[data-testid="volatile-metrics-dot"]').attributes('title')).toBe(
      'Stored in RAM, lost on restart.',
    )
  })

  it('renders nothing when not volatile', () => {
    const w = mount(VolatileMetricsBadge, { props: { volatile: false, since: null, variant: 'dot' } })
    expect(w.find('[data-testid="volatile-metrics-dot"]').exists()).toBe(false)
  })
})
