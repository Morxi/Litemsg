import { Button } from "@/components/ui/button"
import { useTheme } from "@/hooks/use-theme"
import { themes } from "@/lib/themes"
import { cn } from "@/lib/utils"
import { Check, Monitor, Moon, Settings, Sun, X } from "lucide-react"
import * as React from "react"

interface ThemeCustomizerProps {
  children?: React.ReactNode
  onOpenChange?: (open: boolean) => void
  onStateChange?: (isOpen: boolean) => void
}

export function ThemeCustomizer({ children, onOpenChange, onStateChange }: ThemeCustomizerProps) {
  const { theme, setTheme, mode, setMode } = useTheme()
  const [isOpen, setIsOpen] = React.useState(false)

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    onOpenChange?.(open)
    onStateChange?.(open)
  }

  return (
    <>
      {children ? (
        <div onClick={() => handleOpenChange(true)}>
          {children}
        </div>
      ) : (
        <Button
          variant="outline"
          size="icon"
          className="fixed bottom-4 right-4 z-50 rounded-full shadow-lg"
          onClick={() => handleOpenChange(true)}
        >
          <Settings className="h-[1.2rem] w-[1.2rem]" />
          <span className="sr-only">Customize theme</span>
        </Button>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 pointer-events-none">
          <div
            className="fixed inset-0 bg-black/5 backdrop-blur-[0.5px] pointer-events-auto"
            onClick={() => handleOpenChange(false)}
          />
          <div className="relative z-10 pointer-events-auto">
            <div className="sm:max-w-[425px] w-full bg-card/95 backdrop-blur-sm text-card-foreground border-border border shadow-xl rounded-lg p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold leading-none tracking-tight">Theme Customizer</h2>
                  <p className="text-sm text-muted-foreground">
                    Customize your interface colors and mode.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => handleOpenChange(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid gap-6">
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
            </div>
          </div>
        </div>
      )}
    </>
  )
}

