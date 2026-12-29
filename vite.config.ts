import { defineConfig } from 'vite'

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const isUserOrOrganizationSite = repositoryName?.toLowerCase().endsWith('.github.io') ?? false
const defaultBase = process.env.GITHUB_ACTIONS === 'true'
  && repositoryName
  && !isUserOrOrganizationSite
  ? `/${repositoryName}/`
  : '/'

if (process.env.GITHUB_ACTIONS === 'true'
  && (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
  throw new Error(
    'GitHub Pages needs the VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY Actions variables.',
  )
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || defaultBase,
  build: {
    rollupOptions: {
      input: {
        admin: 'index.html',
        publicAttendance: 'public-attendance.html',
      },
    },
  },
})
