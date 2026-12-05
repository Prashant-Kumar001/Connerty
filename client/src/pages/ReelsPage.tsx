import { ReelsFeed } from "@/features/reels/ReelsFeed";
import { usePageTitle } from "@/hooks/usePageTitle";

export default function ReelsPage() {
  usePageTitle("Reels");
  return <ReelsFeed />;
}
