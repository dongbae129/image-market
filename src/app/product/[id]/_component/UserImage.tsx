import React from 'react';

type UserImageProps = {
  user: { name: string | null; image?: string | null };
  email?: string | null;
};
function UserImage({ user, email }: UserImageProps) {
  return (
    <div className="useraccountinfo">
      <div className="userimage">
        {user.image ? (
          <img src={user.image} alt="" />
        ) : (
          <span aria-hidden="true">{user.name?.slice(0, 1) || '🙂'}</span>
        )}
      </div>
      <div className="person">
        <strong>{user.name}</strong>
        {email && <span className="useremail">{email}</span>}
      </div>
    </div>
  );
}
export default UserImage;
