import { Flame, Frown, Heart, Laugh, Sparkles, ThumbsUp } from "lucide-react";

// Reactions are stored by name and drawn as icons.
export const REACTIONS = [
  { kind: "like", label: "Like", icon: ThumbsUp },
  { kind: "love", label: "Love", icon: Heart },
  { kind: "laugh", label: "Haha", icon: Laugh },
  { kind: "wow", label: "Wow", icon: Sparkles },
  { kind: "sad", label: "Sad", icon: Frown },
  { kind: "fire", label: "Fire", icon: Flame },
];
