import * as React from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { useTheme } from "@/components/theme-provider"
import { themes } from "@/lib/themes"
import { cn } from "@/lib/utils"
import { Check, Moon, Sun, Settings, Monitor } from "lucide-react"

interface ThemeCustomizerProps {
  children?: React.ReactNode
}

export function ThemeCustomizer({ children }: ThemeCustomizerProps) {
  const { theme, setTheme, mode, setMode } = useTheme()

  return (
    <Dialog>
      <DialogTrigger asChild>
        {children || (
          <Button variant="outline" size="icon" className="fixed bottom-4 right-4 z-50 rounded-full shadow-lg">
            <Settings className="h-[1.2rem] w-[1.2rem]" />
            <span className="sr-only">Customize theme</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px] bg-card text-card-foreground border-border">
        <DialogHeader>
          <DialogTitle>Theme Customizer</DialogTitle>
          <DialogDescription>
            Customize your interface colors and mode.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 py-4">
          <div className="space-y-1.5">
            <div className="font-semibold leading-none tracking-tight">Mode</div>
            <div className="grid grid-cols-3 gap-2">
              <Button
                variant={"outline"}
                size="sm"
                onClick={() => setMode("light")}
                className={cn(mode === "light" && "border-2 border-primary")}
              >
                <Sun className="mr-2 h-4 w-4" />
                Light
              </Button>
              <Button
                variant={"outline"}
                size="sm"
                onClick={() => setMode("dark")}
                className={cn(mode === "dark" && "border-2 border-primary")}
              >
                <Moon className="mr-2 h-4 w-4" />
                Dark
              </Button>
              <Button
                variant={"outline"}
                size="sm"
                onClick={() => setMode("system")}
                className={cn(mode === "system" && "border-2 border-primary")}
              >
                <Monitor className="mr-2 h-4 w-4" />
                System
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold leading-none tracking-tight">Color</div>
            <div className="grid grid-cols-3 gap-2">
              {themes.map((t) => (
                <Button
                  key={t.name}
                  variant={"outline"}
                  size="sm"
                  onClick={() => setTheme(t.name)}
                  className={cn(
                    "justify-start",
                    theme === t.name && "border-2 border-primary"
                  )}
                >
                  <span
                    className={cn(
                      "mr-2 flex h-5 w-5 items-center justify-center rounded-full",
                      t.activeColor
                    )}
                  >
                    {theme === t.name && (
                      <Check className="h-3 w-3 text-white" />
                    )}
                  </span>
                  {t.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

