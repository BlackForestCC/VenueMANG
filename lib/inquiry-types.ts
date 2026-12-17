export interface SlotConflict {
  code: string;
  event_name: string;
  start_date: string;
  start_time: string;
  end_time: string;
}

export interface SlotBlock {
  title: string;
  start_date: string;
  end_date: string;
}

export interface SlotCheck {
  available: boolean;
  conflicts: SlotConflict[];
  blocks: SlotBlock[];
  alternatives: { date: string; available: boolean }[];
}

export interface InquiryState {
  ok?: boolean;
  error?: string;
  code?: string;
  waitlisted?: boolean;
  eventDate?: string;
  spaceName?: string;
  status?: string;
}
