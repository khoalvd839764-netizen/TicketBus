import React, { useState } from "react";
import { FormField, RadioCards } from "../../components";
import { buildReason } from "../staff/forms";

/** Chọn một lý do có sẵn kèm ghi chú (AD6, AE8, AE17). "Lý do khác" bắt buộc ghi. */
export function useReason(choices: string[]) {
  const [choice, setChoice] = useState(choices[0]);
  const [note, setNote] = useState("");
  return { choices, choice, setChoice, note, setNote, value: buildReason(choice, note) };
}

export function ReasonFields({ reason }: { reason: ReturnType<typeof useReason> }) {
  return (
    <>
      <RadioCards
        name="reason"
        legend="Lý do, bắt buộc"
        value={reason.choice}
        onChange={reason.setChoice}
        options={reason.choices.map((c) => ({ value: c, title: c }))}
      />
      <FormField id="reason-note" label="Ghi rõ thêm">
        <input
          id="reason-note"
          className="tb-input"
          value={reason.note}
          onChange={(e) => reason.setNote(e.target.value)}
          required={reason.choice === "Lý do khác"}
        />
      </FormField>
    </>
  );
}
