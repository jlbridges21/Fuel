export interface TodayNumbers {
  date: string;
  timezone: string;
  units: "imperial" | "metric";
  calories: number;
  calorieTarget: number | null;
  baseCalorieTarget: number | null;
  protein: number;
  proteinTarget: number | null;
  waterMl: number;
}
