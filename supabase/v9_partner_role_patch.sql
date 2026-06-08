-- BTC Smart Money Machine Paid Product v9 partner role patch
-- Run only if your existing database needs the lead/sales partner roles corrected.

-- Simon remains the lead partner: 30% direct customers, can recruit sales partners, receives 5% override.
update btc_paid_partners
set partner_role = 'lead',
    commission_rate = 0.30,
    parent_partner_id = null,
    updated_at = now()
where lower(trim(email)) = lower('simon.r.strand@gmail.com');

-- Test Tyrone is a sales partner under Simon: 25% direct customers, cannot recruit further partners.
update btc_paid_partners child
set partner_role = 'sales_partner',
    commission_rate = 0.25,
    parent_partner_id = parent.id,
    updated_at = now()
from btc_paid_partners parent
where lower(trim(child.email)) = lower('info@tyronebusinesshub.co.uk')
  and parent.referral_code = 'simon-848u';

select email, display_name, referral_code, status, commission_rate, partner_role, parent_partner_id
from btc_paid_partners
where lower(trim(email)) in (
  lower('simon.r.strand@gmail.com'),
  lower('info@tyronebusinesshub.co.uk')
)
order by email;
