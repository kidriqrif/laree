-- No account ever holds a password (20261230000000_codes_only.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(2);

insert into auth.users (id, email, encrypted_password) values ('00000000-0000-4000-a000-00000000000a', 'a@example.test', 'hash');
select is((select encrypted_password from auth.users where email = 'a@example.test'), null, 'a password given at sign-up is dropped');
update auth.users set encrypted_password = 'hash' where email = 'a@example.test';
select is((select encrypted_password from auth.users where email = 'a@example.test'), null, 'and so is one set later');

select * from finish();
rollback;
