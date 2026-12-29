-- People sign in with a code sent to their email, never with a password. The sign-in service still
-- accepts one, so none is ever kept: whoever set it need not own the address.
create function private.drop_password() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.encrypted_password := null;
  return new;
end;
$$;

create trigger codes_only before insert or update of encrypted_password on auth.users
  for each row execute function private.drop_password();

update auth.users set encrypted_password = null where encrypted_password is not null;
