import {
  AdminPanelBody,
  AdminPanelHeader,
  adminPanelClass,
  Button,
  Input,
  responseJson,
  Skeleton,
  Switch,
  useConfirm,
} from "@open-workspace/core/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Shuffle, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { THROWAWAY_LABEL_MAX } from "../shared/module";
import { throwawayApi } from "./api";

const THROWAWAYS_KEY = ["throwaway-addresses"] as const;

const routes = throwawayApi.api["throwaway-addresses"];

// A native select, styled like Input.
const selectClass =
  "border-input bg-surface dark:bg-input/20 focus-visible:border-ring focus-visible:ring-ring/35 h-9 w-full min-w-0 rounded-md border px-2.5 text-sm outline-none focus-visible:ring-3";

/** Settings → Throwaway addresses: receive-only addresses you generate. */
export function ThrowawaySettings() {
  const client = useQueryClient();
  const { confirm, dialog } = useConfirm();

  const list = useQuery({
    queryKey: THROWAWAYS_KEY,
    queryFn: async () => responseJson(await routes.$get()),
  });

  const sendable = list.data?.mailboxes ?? [];
  const [mailboxId, setMailboxId] = useState("");
  const [label, setLabel] = useState("");
  const target = mailboxId || sendable[0]?.id || "";

  const invalidate = () =>
    client.invalidateQueries({ queryKey: THROWAWAYS_KEY });

  const create = useMutation({
    mutationFn: async () =>
      responseJson(await routes.$post({ json: { mailboxId: target, label } })),
    onSuccess: async (result) => {
      setLabel("");
      toast.success(`${result.address.address} is ready`);
      await invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const toggle = useMutation({
    mutationFn: async (input: { id: string; enabled: boolean }) =>
      responseJson(
        await routes[":id"].$patch({
          param: { id: input.id },
          json: { enabled: input.enabled },
        })
      ),
    onSettled: invalidate,
    onError: (error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) =>
      responseJson(await routes[":id"].$delete({ param: { id } })),
    onSettled: invalidate,
    onError: (error) => toast.error(error.message),
  });

  function submit(event: FormEvent) {
    event.preventDefault();

    if (target) create.mutate();
  }

  async function confirmDelete(id: string, address: string) {
    const confirmed = await confirm({
      title: `Delete ${address}?`,
      description:
        "Mail to it is rejected from now on, and you can't get this address back.",
      action: "Delete address",
      destructive: true,
    });

    if (confirmed) remove.mutate(id);
  }

  const mailboxAddress = (id: string) =>
    sendable.find((mailbox) => mailbox.id === id)?.address;

  return (
    <div className={adminPanelClass}>
      {dialog}
      <AdminPanelHeader
        Icon={Shuffle}
        title="Throwaway addresses"
        description="Random addresses for sign-ups and shops; turn one off when it gets spam."
      />
      <AdminPanelBody className="space-y-4">
        <p className="text-muted-foreground text-xs">
          Mail to a throwaway lands in the mailbox you choose. It can only
          receive: replies come from the mailbox's own address. Turning one off
          removes the address, so mail to it is rejected like mail to an unknown
          address; turning it on brings it back if nobody took it meanwhile. The
          label is only visible to you.
        </p>
        {sendable.length ? (
          <form
            className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={submit}
          >
            <select
              aria-label="Mailbox the address delivers to"
              className={selectClass}
              value={target}
              onChange={(event) => setMailboxId(event.target.value)}
            >
              {sendable.map((mailbox) => (
                <option key={mailbox.id} value={mailbox.id}>
                  {mailbox.address}
                </option>
              ))}
            </select>
            <Input
              aria-label="Label"
              placeholder="Label, e.g. the shop (optional)"
              maxLength={THROWAWAY_LABEL_MAX}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Shuffle />
              )}
              Generate
            </Button>
          </form>
        ) : (
          !list.isLoading && (
            <p className="text-muted-foreground text-sm">
              You need send access to a mailbox to create throwaways.
            </p>
          )
        )}
        {list.isLoading ? (
          <Skeleton className="h-12" />
        ) : list.data?.addresses.length ? (
          <ul
            aria-label="Your throwaway addresses"
            className="divide-border/70 border-border divide-y rounded-lg border"
          >
            {list.data.addresses.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 px-3.5 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium select-all">
                    {item.address}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {[
                      item.label,
                      `into ${mailboxAddress(item.mailboxId) ?? "a mailbox"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Switch
                  aria-label={`Receive mail at ${item.address}`}
                  checked={item.enabled}
                  disabled={toggle.isPending}
                  onCheckedChange={(enabled) =>
                    toggle.mutate({ id: item.id, enabled })
                  }
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${item.address}`}
                  disabled={remove.isPending}
                  onClick={() => void confirmDelete(item.id, item.address)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground py-6 text-center text-sm">
            No throwaway addresses yet.
          </p>
        )}
        {list.data && list.data.addresses.length >= list.data.limit && (
          <p className="text-muted-foreground text-xs">
            You have reached the limit of {list.data.limit} addresses.
          </p>
        )}
      </AdminPanelBody>
    </div>
  );
}
