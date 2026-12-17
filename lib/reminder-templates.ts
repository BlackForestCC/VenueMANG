export const REMINDER_TEMPLATES: { key: string; name: string; subject: string; body: string }[] = [
  {
    key: "reminder_30_day",
    name: "30-day reminder",
    subject: "Your event is coming up {{when_text}} — {{event_name}} ({{booking_code}})",
    body: `Hi {{customer_name}},

Your event {{event_name}} is coming up {{when_text}}: {{event_date_long}}, {{start_time_long}} to {{end_time_long}} at {{space_name}}, {{venue_name}}.

{{balance_message}}

{{insurance_message}}

You can view your booking, pay your balance and upload your documents in your customer portal:
{{portal_url}}

Questions? Call {{org_phone}} or email {{org_email}}.

{{org_name}}`,
  },
  {
    key: "reminder_7_day",
    name: "7-day reminder and welcome letter",
    subject: "Your event is coming up {{when_text}} — welcome letter and reminders ({{booking_code}})",
    body: `Hi {{customer_name}},

Your event {{event_name}} is coming up {{when_text}}: {{event_date_long}}, {{start_time_long}} to {{end_time_long}} at {{space_name}}, {{venue_name}}.

{{balance_message}}

{{insurance_message}}

WELCOME LETTER
==============

Dear {{customer_name}},

Thank you for choosing {{org_name}} for {{event_name}}. This letter has the details you need for your event.

EVENT
Event: {{event_name}}
Date: {{event_date_long}}
Event time: {{start_time_long}} to {{end_time_long}}
Space: {{space_name}}
Venue: {{venue_name}}
Address: {{venue_address}}
Expected attendance: {{attendance}}

SETUP AND ROOM
Setup time: {{setup_minutes}} minutes before the event
Cleanup time: {{cleanup_minutes}} minutes after the event
Room setup: {{room_config}}
Tables: {{tables_qty}}
Chairs: {{chairs_qty}}
Kitchen: {{kitchen}}
Equipment: {{equipment}}
Accommodations: {{accommodations}}
Your requests: {{requests}}

PAYMENT
Total: {{total}}
Paid to date: {{paid}}
Balance due: {{balance}}
Refundable deposit on file: {{deposit}}

INSURANCE
{{insurance_message}}

RENTER RULES
{{booking_terms}}

CANCELLATION
{{cancellation_policy}}

CONTACT
{{org_name}}
{{org_address}}
{{org_phone}}
{{org_email}}

Your customer portal: {{portal_url}}

We look forward to hosting your event.
{{org_name}}`,
  },
];
