// Purpose: Register an existing folder as a Workspace from its typed path.
import { useState } from "react";
import { Button } from "@openchart/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@openchart/app/components/ui/dialog";
import { FieldError } from "@openchart/app/components/ui/field";
import { Input } from "@openchart/app/components/ui/input";
import { refusalReason } from "@openchart/app/lib/transport/transport";
import { useCreateWorkspace } from "@openchart/app/lib/workspace/workspace";
import { useWorkspaceView } from "./context";

/**
 * Asks for the full path of a folder, because a browser cannot give the server one.
 * The server checks the folder; its reason shows here and the path stays for a retry.
 * Unmounting resets the form.
 * @example <AddWorkspaceDialog onClose={close} onAdded={select} />
 */
export function AddWorkspaceDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (workspaceId: string) => void;
}) {
  const { transport } = useWorkspaceView();
  const register = useCreateWorkspace(transport);
  const [path, setPath] = useState("");
  const root = path.trim();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !register.isPending) onClose();
      }}
    >
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!root || register.isPending) return;
            register.mutate(root, {
              onSuccess: (workspace) => {
                onClose();
                onAdded(workspace.id);
              },
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Add workspace</DialogTitle>
            <DialogDescription>
              Type or paste the full path of a folder on the computer that runs
              this app, for example /home/me/studies.
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-2">
            <Input
              aria-label="Folder path"
              aria-invalid={register.isError}
              autoComplete="off"
              spellCheck={false}
              value={path}
              onChange={(event) => setPath(event.target.value)}
            />
            {register.isError ? (
              <FieldError>{refusalReason(register.error)}</FieldError>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={register.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!root || register.isPending}>
              Add workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
