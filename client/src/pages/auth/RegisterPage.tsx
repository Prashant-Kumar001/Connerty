import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Field,
  PasswordInput,
  PasswordStrength,
  fieldA11y,
} from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/api";
import {
  applyServerErrors,
  emailSchema,
  passwordSchema,
  usernameSchema,
} from "@/lib/schemas";
import { useAuth } from "@/stores/auth";

const schema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Enter your name")
      .max(50, "Use 50 characters or fewer"),
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
  })
  .refine((d) => !d.password.toLowerCase().includes(d.username), {
    path: ["password"],
    message: "Your password can't contain your username",
  });
type FormValues = z.input<typeof schema>;

export function RegisterPage() {
  const registerUser = useAuth((s) => s.register);
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    mode: "onTouched",
  });

  const password = useWatch({ control, name: "password" }) ?? "";

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await registerUser(values);
      toast.success(`Welcome to Connectly, ${values.name.split(" ")[0]}`, {
        description: "Check your inbox for a link to verify your email.",
      });
      navigate("/", { replace: true });
    } catch (err) {
      if (
        !applyServerErrors(err, setError, [
          "name",
          "username",
          "email",
          "password",
        ])
      )
        setFormError(getErrorMessage(err));
    }
  });

  return (
    <div>
      <h1 className="text-3xl font-semibold">Create your account</h1>
      <p className="mt-2 text-muted-foreground">
        It takes a minute. No credit card, no catch.
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-5">
        {formError && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            {formError}
          </p>
        )}

        <Field label="Name" htmlFor="name" error={errors.name?.message}>
          <Input
            {...fieldA11y("name", errors.name?.message)}
            autoComplete="name"
            autoFocus
            {...register("name")}
          />
        </Field>

        <Field
          label="Username"
          htmlFor="username"
          error={errors.username?.message}
          hint="Letters, numbers and underscores. People find you by this."
        >
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted-foreground">
              @
            </span>
            <Input
              {...fieldA11y("username", errors.username?.message)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="pl-8"
              {...register("username")}
            />
          </div>
        </Field>

        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input
            {...fieldA11y("email", errors.email?.message)}
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            {...register("email")}
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          error={errors.password?.message}
        >
          <PasswordInput
            {...fieldA11y("password", errors.password?.message)}
            autoComplete="new-password"
            {...register("password")}
          />
        </Field>
        <PasswordStrength password={password} />

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="w-full"
        >
          {isSubmitting && <Loader2 className="animate-spin" />}
          Create account
        </Button>
      </form>

      <p className="mt-8 text-center text-[15px] text-muted-foreground">
        Already have an account?{" "}
        <Link
          to="/login"
          className="font-semibold text-foreground underline underline-offset-4 decoration-primary decoration-2 hover:decoration-foreground"
        >
          Log in
        </Link>
      </p>
    </div>
  );
}
