-- 2027 한국수어의 날. 새 Supabase 프로젝트의 SQL Editor에서 아래 전체를 한 번 실행합니다.
-- 동일 SQL을 다시 실행할 수 있으며 기존 정상 데이터는 삭제하지 않습니다.
begin;
create table if not exists public.ksl_metrics (
  day date not null,
  visitor text not null check (visitor ~ '^[0-9a-f]{64}$'),
  kind text not null,
  item text not null,
  hits bigint not null default 1 check (hits > 0),
  points bigint not null default 0 check (points >= 0),
  seconds bigint not null default 0 check (seconds >= 0),
  primary key (day, visitor, kind, item),
  constraint ksl_event_kind_item check (
    (kind in ('visit','external','cert') and item = '') or
    (kind in ('start','finish') and item in ('ox','match','scene','lab')) or
    (kind = 'view' and item in ('home','learn','culture','daily','games','mine')) or
    (kind = 'lesson' and item in ('1','2','3','4','5','6','7'))
  )
);
alter table public.ksl_metrics enable row level security;
revoke all on table public.ksl_metrics from public, anon, authenticated;
grant select, insert, update on table public.ksl_metrics to service_role;

-- 원본의 집계 행 구조를 유지하고 원자적으로 누적. 익명/일반 인증 사용자는 호출 불가.
create or replace function public.ksl_record_metric(
  p_day date, p_visitor text, p_kind text, p_item text, p_points integer, p_seconds integer
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_day is null or p_visitor is null or p_kind is null or p_item is null
     or p_points is null or p_seconds is null
     or p_points not between 0 and 100 or p_seconds not between 0 and 900 then
    raise exception 'invalid metric';
  end if;
  insert into public.ksl_metrics as m (day,visitor,kind,item,hits,points,seconds)
  values (p_day,p_visitor,p_kind,p_item,1,
    case when p_kind='finish' then p_points else 0 end,
    case when p_kind='finish' and p_item='lab' then p_seconds else 0 end)
  on conflict (day,visitor,kind,item) do update
  set hits=m.hits+1, points=m.points+excluded.points, seconds=m.seconds+excluded.seconds;
end;
$$;
revoke execute on function public.ksl_record_metric(date,text,text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.ksl_record_metric(date,text,text,text,integer,integer) to service_role;

-- 운영자 보고서: 기간 전체의 브라우저별 중복 제외 인원, 일별/활동별 집계 1회 RPC.
create or replace function public.ksl_report(p_from date,p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with filtered as materialized (
  select * from public.ksl_metrics where day between p_from and p_to
),
counts as (
  select day, grouping(day) as is_total,
    coalesce(sum(hits) filter (where kind='visit'),0) as opens,
    count(distinct visitor) filter (where kind='visit') as visitors,
    count(distinct visitor) filter (where kind='start') as players,
    coalesce(sum(hits) filter (where kind='start'),0) as attempts,
    count(distinct visitor) filter (where kind='finish') as finishers,
    coalesce(sum(hits) filter (where kind='finish'),0) as finishes,
    count(distinct visitor) filter (where kind='cert') as recipients,
    coalesce(sum(hits) filter (where kind='cert'),0) as certs,
    coalesce(sum(hits) filter (where kind='external'),0) as clicks
  from filtered
  group by grouping sets ((), (day))
),
items as (
  select kind,item,count(distinct visitor) as users,sum(hits) as hits,
    round(sum(points)::numeric/nullif(sum(hits),0),1) as score,
    round(sum(seconds)::numeric/nullif(sum(hits),0),1) as seconds
  from filtered
  group by kind,item
)
select jsonb_build_object(
  'total',(select to_jsonb(c)-'day'-'is_total' from counts c where is_total=1),
  'days',coalesce((select jsonb_agg(to_jsonb(c)-'is_total' order by day desc) from counts c where is_total=0),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by kind,item) from items i),'[]'::jsonb)
);
$$;
revoke execute on function public.ksl_report(date,date) from public, anon, authenticated;
grant execute on function public.ksl_report(date,date) to service_role;
commit;
