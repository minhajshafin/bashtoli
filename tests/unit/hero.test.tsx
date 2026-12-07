import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Hero } from '@/components/storefront/hero'
import type { HeroSlideItem } from '@/lib/constants/hero-slides'

vi.mock('next/image', () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      fill?: boolean
      priority?: boolean
      quality?: number
      fetchPriority?: string
    }
  ) => {
    const { fill: _fill, priority: _priority, quality: _quality, fetchPriority: _fp, ...rest } =
      props
    void _fill
    void _priority
    void _quality
    void _fp
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />
  },
}))

const SLIDES: HeroSlideItem[] = [
  {
    id: 'slide-1',
    image_url: '/slide-1.jpg',
    alt_text: 'Fountain pen notebook set',
    badge_text: 'New Collection',
    badge_color_preset: 'gold',
    link_url: '/products',
    subtext: 'Now in store & online',
    sort_order: 0,
    active: true,
  },
  {
    id: 'slide-2',
    image_url: '/slide-2.jpg',
    alt_text: 'Bamboo paper pads',
    badge_text: 'Limited Stock',
    badge_color_preset: 'forest',
    link_url: '/products?category=notebooks',
    subtext: '',
    sort_order: 1,
    active: true,
  },
]

describe('Hero slideshow badge', () => {
  it('renders badge_text only on the top pill tag without the removed floating card', () => {
    render(<Hero slides={SLIDES} />)

    expect(screen.queryByText(/archive/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/featured/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Now in store & online')).not.toBeInTheDocument()
    expect(screen.getAllByText('New Collection')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Go to slide 2' }))
    expect(screen.getAllByText('Limited Stock')).toHaveLength(1)
    expect(screen.queryByText('Now in store & online')).not.toBeInTheDocument()
  })
})
