"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ModalDialog } from "@/components/ui/ModalDialog";

export function ModalProbe() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <main className="cd-modal-probe">
      <Button
        type="button"
        variant="primary"
        onClick={() => setIsOpen(true)}
      >
        Open dialog
      </Button>
      <ModalDialog
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Dialog behavior probe"
      >
        <div className="cd-modal-probe-content">
          <Input label="Probe field" />
          <Button type="button" variant="secondary">
            Secondary action
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={(event) =>
              event.currentTarget.closest("dialog")?.close()
            }
          >
            Programmatic close
          </Button>
        </div>
      </ModalDialog>
    </main>
  );
}
