// Offline icon set for the existing Anc-music themes. Avoid 1,800 dynamic imports.
import {
  Heart, Cloud, Sparkles, Sun, Star, Flame, Camera, Snowflake, Flower, Moon, Music,
  Ear, Umbrella, Bird, Waves, Wind, Coffee, Clock, Smile, Leaf, CloudRain, HeartCrack,
  Dot, Circle, CircleDot, Headphones, Music2, Piano, Guitar, Mic, Disc3, Mountain,
  Orbit, Diamond, Feather, Cat, MoonStar, Asterisk, Sparkle, Lightbulb, Rainbow, Zap
} from 'lucide-react'
const icons = { Heart, Cloud, Sparkles, Sun, Star, Flame, Camera, Snowflake, Flower, Moon, Music,
  Ear, Umbrella, Bird, Waves, Wind, Coffee, Clock, Smile, Leaf, CloudRain, HeartCrack, Dot,
  Circle, CircleDot, Headphones, Music2, Piano, Guitar, Mic, Disc3, Mountain,
  Orbit, Diamond, Feather, Cat, MoonStar, Asterisk, Sparkle, Lightbulb, Rainbow, Zap }
export default Object.fromEntries(Object.entries(icons).map(([name, icon]) => [
  name.replace(/([a-z])([A-Z0-9])/g, '$1-$2').toLowerCase(), async () => ({ default: icon })
]))
