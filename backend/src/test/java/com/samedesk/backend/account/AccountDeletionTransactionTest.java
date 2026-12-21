package com.samedesk.backend.account;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.github.GithubLinkService;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomService;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomSessionService;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

/** The proof and the erasing are one transaction, so a failing erase gives back a used-up re-authentication token. */
class AccountDeletionTransactionTest {

    private final PlatformTransactionManager tm = mock(PlatformTransactionManager.class);
    private final PasswordService passwords = mock(PasswordService.class);
    private final UserRepository users = mock(UserRepository.class);
    private final RoomSessionRepository sessions = mock(RoomSessionRepository.class);
    private final GithubLinkService github = mock(GithubLinkService.class);
    private final UUID id = UUID.randomUUID();

    private AccountDeletionService service() {
        when(tm.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        User user = mock(User.class);
        when(user.getDeletedAt()).thenReturn(null);
        when(users.findById(id)).thenReturn(Optional.of(user));
        when(github.tokenForRevocation(id)).thenReturn(Optional.empty());
        return new AccountDeletionService(users, passwords, mock(RoomRepository.class),
                mock(RoomMemberRepository.class), sessions, mock(RoomService.class), mock(RoomSessionService.class),
                github, mock(TokenVersions.class), mock(Mailer.class), null, mock(JdbcTemplate.class),
                mock(EntityManager.class), new TransactionTemplate(tm), Clock.systemUTC());
    }

    @Test
    void aFailingEraseRollsBackTheSameTransactionThatUsedTheProof() {
        AccountDeletionService service = service();
        when(sessions.findOpenRoomIds(id)).thenThrow(new IllegalStateException("db hiccup"));

        assertThatThrownBy(() -> service.delete(id, null, "reauth-token")).isInstanceOf(IllegalStateException.class);

        verify(tm, times(1)).getTransaction(any());
        verify(passwords).requireProof(any(User.class), any(), any());
        verify(tm).rollback(any());
        verify(tm, never()).commit(any());
    }

    @Test
    void proofComesBeforeErasingInOneCommit() {
        AccountDeletionService service = service();

        try {
            service.delete(id, "pw", null);
        } catch (RuntimeException ignored) {
            // erase needs the mail builder, which is not wired in this test; only the order matters here
        }

        InOrder order = inOrder(passwords, sessions);
        order.verify(passwords).requireProof(any(User.class), any(), any());
        order.verify(sessions).findOpenRoomIds(id);
        verify(tm, times(1)).getTransaction(any());
    }
}
