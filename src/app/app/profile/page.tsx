import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { AvatarUploader } from "@/features/profile/avatar-uploader";
import { ProfileForm } from "@/features/profile/profile-form";
import { LEVEL_LABELS } from "@/lib/constants/app";
import { isStorageConfigured, resolveAvatarUrl } from "@/lib/storage/s3";
import { getSessionContext } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Profile",
  robots: { index: false },
};

export default async function ProfilePage() {
  const session = await getSessionContext();
  if (!session) redirect("/login");

  const { profile, email } = session;
  const avatarUrl = await resolveAvatarUrl(profile.avatar_url);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Profile" description="How OnTalk sees you." />

      <Card>
        <CardBody className="space-y-5">
          <div className="min-w-0">
            <p className="text-lg font-semibold text-foreground">
              {profile.display_name}
            </p>
            <p className="truncate text-sm text-muted-foreground">{email}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge tone="primary">
                {profile.english_level} — {LEVEL_LABELS[profile.english_level]}
              </Badge>
              {profile.interests.slice(0, 3).map((interest) => (
                <Badge key={interest}>{interest}</Badge>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <AvatarUploader
              name={profile.display_name}
              avatarUrl={avatarUrl}
              enabled={isStorageConfigured()}
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <ProfileForm
            defaultValues={{
              displayName: profile.display_name,
              englishLevel: profile.english_level,
              learningGoal: profile.learning_goal ?? "personal",
              dailyMinutesGoal: profile.daily_minutes_goal,
            }}
          />
        </CardBody>
      </Card>
    </div>
  );
}
