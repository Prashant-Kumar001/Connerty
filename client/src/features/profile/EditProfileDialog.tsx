import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field, fieldA11y } from "@/components/common/Field";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError, getErrorMessage } from "@/lib/api";
import { applyServerErrors } from "@/lib/schemas";
import type { SelfUser } from "@/lib/types";
import { ACCEPT_IMAGES, uploadImageTo, validateMediaFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { profileKey } from "./queries";

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(50, "Names can be up to 50 characters"),
  bio: z.string().trim().max(160, "Bios can be up to 160 characters"),
  location: z.string().trim().max(60, "Locations can be up to 60 characters"),
  website: z
    .string()
    .trim()
    .max(200)
    .refine(
      (v) => v === "" || /^https?:\/\/[^\s.]+\.\S+$/i.test(v),
      "Enter a full link, like https://example.com",
    ),
  isPrivate: z.boolean(),
});
type Values = z.infer<typeof schema>;

type ImageField = "avatar" | "cover";

function ImagePicker({
  field,
  user,
  busy,
  onPick,
  onRemove,
}: {
  field: ImageField;
  user: SelfUser;
  busy: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const url = user[field]?.url;
  const label = field === "avatar" ? "profile photo" : "cover photo";

  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        type="file"
        accept={ACCEPT_IMAGES}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Camera />}{" "}
        {url ? `Change ${label}` : `Add ${label}`}
      </Button>
      {url && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={onRemove}
          aria-label={`Remove ${label}`}
        >
          <Trash2 /> Remove
        </Button>
      )}
    </div>
  );
}

export function EditProfileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useAuth((s) => s.user);
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState<ImageField | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    values: user
      ? {
          name: user.name,
          bio: user.bio ?? "",
          location: user.location ?? "",
          website: user.website ?? "",
          isPrivate: user.isPrivate,
        }
      : undefined,
  });

  const save = useMutation({
    mutationFn: async (v: Values) =>
      (await api.patch<{ user: SelfUser }>("/users/me", v)).data.user,
    onSuccess: (updated) => {
      useAuth.getState().setUser(updated);
      void queryClient.invalidateQueries({
        queryKey: profileKey(updated.username),
      });
      toast.success("Profile saved");
      onOpenChange(false);
    },
    onError: (err) => {
      if (
        applyServerErrors(err, setError, ["name", "bio", "location", "website"])
      )
        return;
      toast.error(getErrorMessage(err));
    },
  });

  if (!user) return null;

  const refreshAfterImage = (updated: SelfUser) => {
    useAuth.getState().setUser(updated);
    void queryClient.invalidateQueries({
      queryKey: profileKey(updated.username),
    });
  };

  const upload = async (field: ImageField, file: File) => {
    const problem = validateMediaFile(file, { imagesOnly: true });
    if (problem) {
      toast.error(problem);
      return;
    }
    setUploading(field);
    try {
      const { user: updated } = await uploadImageTo<{ user: SelfUser }>(
        `/users/me/${field}`,
        file,
      );
      refreshAfterImage(updated);
      toast.success(
        field === "avatar" ? "Profile photo updated" : "Cover photo updated",
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === "UPLOADS_DISABLED"
          ? "Photo uploads are off on this server"
          : getErrorMessage(err, "Couldn't upload that photo."),
      );
    } finally {
      setUploading(null);
    }
  };

  const remove = async (field: ImageField) => {
    setUploading(field);
    try {
      refreshAfterImage(
        (await api.delete<{ user: SelfUser }>(`/users/me/images/${field}`)).data
          .user,
      );
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUploading(null);
    }
  };

  const bio = watch("bio") ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby="edit-profile-desc">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription id="edit-profile-desc">
            Changes show on your profile right away.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="relative h-24 overflow-hidden rounded-xl bg-linear-to-br from-primary/30 via-muted to-muted">
            {user.cover?.url && (
              <img
                src={user.cover.url}
                alt=""
                className="size-full object-cover"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <UserAvatar name={user.name} src={user.avatar?.url} size="lg" />
            <ImagePicker
              field="avatar"
              user={user}
              busy={uploading === "avatar"}
              onPick={(f) => void upload("avatar", f)}
              onRemove={() => void remove("avatar")}
            />
            <ImagePicker
              field="cover"
              user={user}
              busy={uploading === "cover"}
              onPick={(f) => void upload("cover", f)}
              onRemove={() => void remove("cover")}
            />
          </div>
        </div>

        <form
          onSubmit={handleSubmit((v) => save.mutate(v))}
          noValidate
          className="grid gap-4"
        >
          <Field label="Name" htmlFor="name" error={errors.name?.message}>
            <Input
              {...fieldA11y("name", errors.name?.message)}
              autoComplete="name"
              maxLength={60}
              {...register("name")}
            />
          </Field>
          <Field label="Bio" htmlFor="bio" error={errors.bio?.message}>
            <Textarea
              {...fieldA11y("bio", errors.bio?.message)}
              rows={3}
              {...register("bio")}
            />
            <span
              className={cn(
                "tnum mt-1 block text-right text-xs",
                bio.length > 160 ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {bio.length} / 160
            </span>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Location"
              htmlFor="location"
              error={errors.location?.message}
            >
              <Input
                {...fieldA11y("location", errors.location?.message)}
                autoComplete="off"
                {...register("location")}
              />
            </Field>
            <Field
              label="Website"
              htmlFor="website"
              error={errors.website?.message}
            >
              <Input
                {...fieldA11y("website", errors.website?.message)}
                inputMode="url"
                placeholder="https://"
                autoComplete="url"
                {...register("website")}
              />
            </Field>
          </div>
          <label className="flex items-start justify-between gap-4 rounded-xl border p-3.5">
            <span>
              <span className="block text-[15px] font-medium">
                Private account
              </span>
              <span className="block text-[13px] text-muted-foreground">
                People must request to follow you.
              </span>
            </span>
            <Switch
              checked={watch("isPrivate")}
              onCheckedChange={(v) =>
                setValue("isPrivate", v, { shouldDirty: true })
              }
              aria-label="Private account"
            />
          </label>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="ink"
              disabled={!isDirty || save.isPending}
            >
              {save.isPending && <Loader2 className="animate-spin" />} Save
              changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
