import { CommunityGroupView } from "@/components/community/group-view";

type Props = { params: Promise<{ groupId: string }> };
export default async function CommunityGroupPage({ params }: Props) {
  const { groupId } = await params;
  return <CommunityGroupView groupId={groupId} />;
}
