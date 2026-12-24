import { Circle, CircleDot, CircleMinus, EyeOff } from "lucide-react";

export const AVAILABILITY = [
  { id: "available", label: "Available", icon: CircleDot },
  { id: "away", label: "Away", icon: Circle },
  { id: "busy", label: "Busy", icon: CircleMinus },
  { id: "invisible", label: "Invisible", icon: EyeOff },
];
