import type { Theme } from "@/lib/themes"
import { createContext, useContext, useEffect, useState } from "react"

type Mode = "dark" | "light" | "system"

interface ThemeProviderProps {
  children: React.ReactNode
  defaultMode?: Mode
  defaultTheme?: Theme
  storageKey?: string
}

interface ThemeProviderState {
  mode: Mode
  theme: Theme
  setMode: (mode: Mode) => void
  setTheme: (theme: Theme) => void
}

const initialState: ThemeProviderState = {
  mode: "system",
  theme: "zinc",
  setMode: () => null,
  setTheme: () => null,
}

const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

export function ThemeProvider({
  children,
  defaultMode = "system",
  defaultTheme = "zinc",
  storageKey = "vite-ui-theme",
  ...props
}: ThemeProviderProps) {
  const [mode, setMode] = useState<Mode>(
    () => (localStorage.getItem(`${storageKey}-mode`) as Mode) || defaultMode
  )
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem(`${storageKey}-color`) as Theme) || defaultTheme
  )

  useEffect(() => {
    const root = window.document.documentElement
    // const body = window.document.body

    // Handle Mode
    root.classList.remove("light", "dark")

    if (mode === "system") {
      const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
        .matches
        ? "dark"
        : "light"

      root.classList.add(systemTheme)
    } else {
      root.classList.add(mode)
    }
  }, [mode])

  useEffect(() => {
    const body = window.document.body
    
    // Handle Theme Color
    // Remove all existing theme classes
    body.classList.forEach((className) => {
      if (className.startsWith("theme-")) {
        body.classList.remove(className)
      }
    })

    if (theme !== "zinc") {
      body.classList.add(`theme-${theme}`)
    }
  }, [theme])

  const value = {
    mode,
    setMode: (mode: Mode) => {
      localStorage.setItem(`${storageKey}-mode`, mode)
      setMode(mode)
    },
    theme,
    setTheme: (theme: Theme) => {
      localStorage.setItem(`${storageKey}-color`, theme)
      setTheme(theme)
    },
  }

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeProviderContext)

  if (context === undefined)
    throw new Error("useTheme must be used within a ThemeProvider")

  return context
}

