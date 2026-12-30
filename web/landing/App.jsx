'use client'
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react'
import { useEffect } from 'react'
import { useRevealObserver } from './lib/hooks'
import { initTracking } from './lib/track'
import Navbar from './components/layout/Navbar'
import Footer from './components/layout/Footer'
import Hero from './components/hero/Hero'
import Stats from './components/sections/Stats'
import Manifesto from './components/sections/Manifesto'
import HowItWorks from './components/sections/HowItWorks'
import Features from './components/sections/Features'
import Dashboard from './components/sections/Dashboard'
import YourData from './components/sections/YourData'
import WhoItsFor from './components/sections/WhoItsFor'
import Stories from './components/sections/Stories'
import Reviews from './components/sections/Reviews'
import Faq from './components/sections/Faq'
import BlogBanner from './components/sections/BlogBanner'
import Download from './components/sections/Download'

export default function App() {
  useRevealObserver()
  useEffect(() => initTracking(), [])
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <a href="#main" className="skip-link">Skip to content</a>
        <Navbar />
        <main id="main">
          <Hero />
          <Stats />
          <Manifesto />
          <HowItWorks />
          <Features />
          <Dashboard />
          <YourData />
          <WhoItsFor />
          <Stories />
          <Reviews />
          <Faq />
          <BlogBanner />
          <Download />
        </main>
        <Footer />
      </LazyMotion>
    </MotionConfig>
  )
}
