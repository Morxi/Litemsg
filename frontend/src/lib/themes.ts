export type Theme = "zinc" | "red" | "rose" | "orange" | "green" | "blue" | "yellow" | "violet"

export const themes: { name: Theme; label: string; activeColor: string }[] = [
  { name: "zinc", label: "Zinc", activeColor: "bg-zinc-900" },
  { name: "red", label: "Red", activeColor: "bg-red-600" },
  { name: "rose", label: "Rose", activeColor: "bg-rose-600" },
  { name: "orange", label: "Orange", activeColor: "bg-orange-600" },
  { name: "green", label: "Green", activeColor: "bg-green-600" },
  { name: "blue", label: "Blue", activeColor: "bg-blue-600" },
  { name: "yellow", label: "Yellow", activeColor: "bg-yellow-500" },
  { name: "violet", label: "Violet", activeColor: "bg-violet-600" },
]

