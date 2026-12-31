-- 선택 사항. schema.sql 실행 후 SQL Editor에서 전체 실행.
-- 임시 테스트 데이터를 넣고 ROLLBACK 하므로 실적에는 반영되지 않습니다.
begin;
do $$
declare r jsonb;
declare v text := repeat('f',64);
begin
  if exists (select 1 from public.ksl_metrics where day between date '2099-12-29' and date '2099-12-30') then
    raise exception 'Reserved test dates are already in use.';
  end if;
  if has_table_privilege('anon','public.ksl_metrics','SELECT') or
     has_table_privilege('authenticated','public.ksl_metrics','SELECT') or
     has_function_privilege('anon','public.ksl_record_metric(date,text,text,text,integer,integer)','EXECUTE') or
     has_function_privilege('authenticated','public.ksl_report(date,date)','EXECUTE') then
    raise exception 'Unsafe permissions';
  end if;
  perform public.ksl_record_metric('2099-12-29',v,'visit','',0,0);
  perform public.ksl_record_metric('2099-12-29',v,'visit','',0,0);
  perform public.ksl_record_metric('2099-12-30',v,'visit','',0,0);
  perform public.ksl_record_metric('2099-12-30',v,'start','lab',0,0);
  perform public.ksl_record_metric('2099-12-30',v,'finish','lab',100,60);
  r:=public.ksl_report('2099-12-29','2099-12-30');
  if (r->'total'->>'opens')::int is distinct from 3 or
     (r->'total'->>'visitors')::int is distinct from 1 or
     (r->'total'->>'finishes')::int is distinct from 1 or
     jsonb_array_length(r->'days')<>2 then
    raise exception 'Unexpected aggregate result';
  end if;
  r:=public.ksl_report('2099-12-31','2099-12-31');
  if (r->'total'->>'visitors')::int is distinct from 0 or
     jsonb_array_length(r->'days')<>0 then
    raise exception 'Unexpected empty report';
  end if;
end $$;
select 'PASS: event accumulation, deduplication, empty report and access privileges.' as result;
rollback;
