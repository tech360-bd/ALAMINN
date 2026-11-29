import { CommunityGroupModeration } from "@/components/community/group-moderation";

type Props = { params: Promise<{ groupId: string }> };
export default async function CommunityGroupModerationPage({ params }: Props) {
  const { groupId } = await params;
  return <CommunityGroupModeration groupId={groupId} />;
}
